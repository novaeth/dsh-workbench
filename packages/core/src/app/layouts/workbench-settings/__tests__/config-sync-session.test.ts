import { describe, expect, it } from 'vitest';
import type { ApiResponse, WriteOutcome } from '@dsh-workbench/shared';
import type {
  ConfigSyncApplied,
  ConfigSyncRow,
  ConfigSyncSnapshot,
} from '@dsh-workbench/shared/contract/protocol/config-sync';
import {
  createConfigSyncSession,
  type ConfigSyncSession,
  type ConfigSyncSessionTimers,
} from '../items/config-sync-session';

function row(key: string, state: 'new' | 'differs' = 'new'): ConfigSyncRow {
  return {
    key,
    id: key.replace('id:', ''),
    state,
    body: `- ${key}`,
    ownBody: state === 'differs' ? `- ${key}` : null,
    missing: [],
  };
}

function snapshot(patch: Partial<ConfigSyncSnapshot> = {}): ConfigSyncSnapshot {
  return {
    self: 'workbench',
    home: '/home',
    source: 'web',
    profiles: [{ name: 'web', readable: true, candidates: 2 }],
    rows: [row('id:a'), row('id:b', 'differs')],
    emptyProviders: false,
    ...patch,
  };
}

function answer(value: ConfigSyncSnapshot): ApiResponse<ConfigSyncSnapshot> {
  return { ok: true, ...value };
}

function failure(message = '宿主返回 HTTP 500'): ApiResponse<ConfigSyncSnapshot> {
  return { ok: false, error: { code: 'http', message } };
}

function clock(): {
  timers: ConfigSyncSessionTimers;
  delays: number[];
  advance(ms: number): Promise<void>;
} {
  let now = 0;
  let nextId = 1;
  const delays: number[] = [];
  const tasks = new Map<number, { at: number; run: () => void }>();
  const timers: ConfigSyncSessionTimers = {
    setTimeout(callback, delayMs) {
      const id = nextId;
      nextId += 1;
      delays.push(delayMs);
      tasks.set(id, { at: now + delayMs, run: callback });
      return id;
    },
    clearTimeout(handle) {
      tasks.delete(handle as number);
    },
  };
  const flush = async (): Promise<void> => {
    for (let index = 0; index < 20; index += 1) await Promise.resolve();
  };
  return {
    timers,
    delays,
    async advance(ms: number) {
      const target = now + ms;
      for (;;) {
        let nextEntry: [number, { at: number; run: () => void }] | undefined;
        for (const entry of tasks) {
          if (entry[1].at > target) continue;
          if (nextEntry === undefined || entry[1].at < nextEntry[1].at) nextEntry = entry;
        }
        if (nextEntry === undefined) break;
        tasks.delete(nextEntry[0]);
        now = nextEntry[1].at;
        nextEntry[1].run();
        await flush();
      }
      now = target;
      await flush();
    },
  };
}

interface PendingRead {
  readonly source: string;
  readonly signal: AbortSignal;
  resolve(response: ApiResponse<ConfigSyncSnapshot>): void;
}

interface PendingWrite {
  readonly body: Record<string, unknown>;
  resolve(outcome: WriteOutcome<ConfigSyncApplied>): void;
}

interface Harness {
  readonly session: ConfigSyncSession;
  readonly reads: readonly PendingRead[];
  readonly writes: readonly PendingWrite[];
  readonly delays: number[];
  resolveWrite(outcome: WriteOutcome<ConfigSyncApplied>): Promise<void>;
  bumpFact(): Promise<void>;
  advance(ms: number): Promise<void>;
  flush(): Promise<void>;
}

function harnessOf(): Harness {
  const time = clock();
  const reads: PendingRead[] = [];
  const writes: PendingWrite[] = [];
  const factListeners = new Set<() => void>();
  const flush = async (): Promise<void> => {
    for (let index = 0; index < 20; index += 1) await Promise.resolve();
  };
  const session = createConfigSyncSession({
    read: (source, signal) =>
      new Promise<ApiResponse<ConfigSyncSnapshot>>((resolve) => {
        reads.push({ source, signal, resolve });
      }),
    write: (body) =>
      new Promise<WriteOutcome<ConfigSyncApplied>>((resolve) => {
        writes.push({ body, resolve });
      }),
    subscribeFact: (listener) => {
      factListeners.add(listener);
      return () => {
        factListeners.delete(listener);
      };
    },
    timers: time.timers,
  });
  return {
    session,
    reads,
    writes,
    delays: time.delays,
    flush,
    async resolveWrite(outcome) {
      writes[writes.length - 1]?.resolve(outcome);
      await flush();
    },
    async bumpFact() {
      for (const listener of [...factListeners]) listener();
      await flush();
    },
    advance: time.advance,
  };
}

async function openWith(h: Harness, value: ConfigSyncSnapshot = snapshot()): Promise<void> {
  h.session.setOpen(true);
  h.reads[h.reads.length - 1]?.resolve(answer(value));
  await h.flush();
}

describe('配置同步 session：打开才读、默认勾 new 行、勾选与写回', () => {
  it('★ 打开前不读；读到快照后默认勾 new 行，切源重读并丢掉旧的 applied', async () => {
    const h = harnessOf();
    expect(h.session.snapshot().phase).toBe('idle');
    expect(h.reads.length).toBe(0);

    h.session.setOpen(true);
    expect(h.reads.map((one) => one.source)).toEqual(['']);
    expect(h.session.snapshot().phase).toBe('loading');

    h.reads[0]?.resolve(answer(snapshot()));
    await h.flush();
    const ready = h.session.snapshot();
    expect(ready.phase).toBe('ready');
    expect(ready.picked).toEqual(['id:a']);
    expect(ready.chosen.map((one) => one.key)).toEqual(['id:a']);
    expect(ready.canApply).toBe(true);

    h.session.selectSource('wb2');
    expect(h.reads.map((one) => one.source)).toEqual(['', 'wb2']);
    expect(h.session.snapshot().phase).toBe('loading');
    expect(h.session.snapshot().value).toBeUndefined();

    h.reads[1]?.resolve(answer(snapshot({ source: 'wb2', profiles: [{ name: 'wb2', readable: true, candidates: 1 }], rows: [] })));
    await h.flush();
    expect(h.session.snapshot().value?.source).toBe('wb2');
    expect(h.session.snapshot().canApply).toBe(false);
  });

  it('勾选两行后应用：写回只带差异行的 overwrite，成功后重读并把勾选落回默认', async () => {
    const h = harnessOf();
    await openWith(h);
    h.session.toggle('id:b', true);
    expect(h.session.snapshot().picked).toEqual(['id:a', 'id:b']);
    expect(h.session.snapshot().chosen).toHaveLength(2);

    h.session.apply();
    expect(h.session.snapshot().writing).toBe(true);
    expect(h.writes.map((one) => one.body)).toEqual([
      { source: 'web', keys: ['id:a', 'id:b'], overwrite: ['id:b'] },
    ]);

    await h.resolveWrite({ ok: true, value: { written: ['a', 'b'], skipped: [], verified: true } });
    expect(h.session.snapshot().applied).toEqual({ written: ['a', 'b'], skipped: [], verified: true });
    expect(h.reads.length).toBe(2);

    h.reads[1]?.resolve(answer(snapshot({ rows: [row('id:a')] })));
    await h.flush();
    const after = h.session.snapshot();
    expect(after.phase).toBe('ready');
    expect(after.picked).toEqual(['id:a']);
    expect(after.writing).toBe(false);
    expect(after.applied).toEqual({ written: ['a', 'b'], skipped: [], verified: true });
  });

  it('写回失败：给失败文案，保留勾选，不重读', async () => {
    const h = harnessOf();
    await openWith(h);
    h.session.toggle('id:b', true);
    h.session.apply();
    await h.resolveWrite({ ok: false, message: '写不进去' });
    const after = h.session.snapshot();
    expect(after.writeFailed).toBe('写不进去');
    expect(after.applied).toBeNull();
    expect(after.writing).toBe(false);
    expect(after.picked).toEqual(['id:a', 'id:b']);
    expect(h.reads.length).toBe(1);
  });

  it('没有可应用的行时 apply 不发写', async () => {
    const h = harnessOf();
    await openWith(h, snapshot({ rows: [row('id:b', 'differs')] }));
    expect(h.session.snapshot().canApply).toBe(false);
    h.session.apply();
    expect(h.writes).toEqual([]);
  });
});

describe('配置同步 session：失败自动重试与读状态', () => {
  it('★ 读失败 1.2 秒后自动重试一次，再失败就停；手动重读把重试次数归零', async () => {
    const h = harnessOf();
    h.session.setOpen(true);
    h.reads[0]?.resolve(failure());
    await h.flush();
    expect(h.session.snapshot().phase).toBe('error');
    expect(h.session.snapshot().error).toEqual({ code: 'http', message: '宿主返回 HTTP 500' });
    expect(h.delays).toEqual([1200]);

    await h.advance(1200);
    expect(h.reads.length).toBe(2);
    h.reads[1]?.resolve(failure('还是不行'));
    await h.flush();
    expect(h.session.snapshot().phase).toBe('error');
    await h.advance(5000);
    expect(h.reads.length).toBe(2);

    h.session.retry();
    expect(h.reads.length).toBe(3);
    h.reads[2]?.resolve(failure('第三次'));
    await h.flush();
    expect(h.delays).toEqual([1200, 1200]);
    await h.advance(1200);
    expect(h.reads.length).toBe(4);
  });

  it('同源刷新失败留住旧值，不报失败也不重试；换源失败丢掉旧值并自动重试', async () => {
    const h = harnessOf();
    await openWith(h);
    h.session.retry();
    expect(h.session.snapshot().phase).toBe('loading');
    h.reads[1]?.resolve(failure());
    await h.flush();
    expect(h.session.snapshot().phase).toBe('ready');
    expect(h.session.snapshot().error).toBeNull();
    expect(h.session.snapshot().value?.source).toBe('web');
    expect(h.delays).toEqual([]);

    h.session.selectSource('wb2');
    h.reads[2]?.resolve(failure('来源坏了'));
    await h.flush();
    expect(h.session.snapshot().phase).toBe('error');
    expect(h.session.snapshot().value).toBeUndefined();
    expect(h.delays).toEqual([1200]);
  });

  it('选回同一个来源不重读，但会清掉 applied 与勾选', async () => {
    const h = harnessOf();
    await openWith(h);
    h.session.toggle('id:b', true);
    h.session.selectSource('');
    expect(h.reads.length).toBe(1);
    expect(h.session.snapshot().picked).toEqual(['id:a']);
  });

  it('读坏时给 broken 的路径取自快照；没给路径就不算 broken', async () => {
    const h = harnessOf();
    await openWith(h, snapshot({ reason: '无法解析', unreadablePath: '/home/profiles/web/cordis.patch.yml' }));
    expect(h.session.snapshot().broken).toEqual({
      path: '/home/profiles/web/cordis.patch.yml',
      reason: '无法解析',
    });
    h.session.retry();
    h.reads[1]?.resolve(answer(snapshot({ reason: '无法解析' })));
    await h.flush();
    expect(h.session.snapshot().broken).toBeNull();
  });

  it('事实变化时同源重读；关掉后不再读，重新打开会重新读', async () => {
    const h = harnessOf();
    await openWith(h);
    await h.bumpFact();
    expect(h.reads.length).toBe(2);
    h.reads[1]?.resolve(answer(snapshot()));
    await h.flush();

    h.session.setOpen(false);
    expect(h.session.snapshot().phase).toBe('idle');
    expect(h.session.snapshot().value).toBeUndefined();
    await h.bumpFact();
    expect(h.reads.length).toBe(2);

    h.session.setOpen(true);
    expect(h.reads.length).toBe(3);
    h.session.dispose();
    h.session.setOpen(false);
    h.session.selectSource('wb2');
    h.session.toggle('id:a', false);
    h.session.apply();
    h.session.retry();
    expect(h.reads.length).toBe(3);
  });
});