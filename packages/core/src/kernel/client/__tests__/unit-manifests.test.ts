import { describe, expect, it, vi } from 'vitest';
import type { UnitManifest } from '@dsh-workbench/shared';
import {
  createUnitManifests,
  type UnitManifestsResponse,
  type UnitManifestsOptions,
  type UnitManifestsTimers,
} from '../unit-manifests';

function manifest(id: string): UnitManifest {
  return { id, titleKey: `${id}.title`, card: { order: 10 }, tools: [], host: { inject: [] } };
}

function payload(manifests: readonly UnitManifest[], installable?: readonly string[]): UnitManifestsResponse {
  return {
    ok: true,
    manifests: [...manifests],
    ...(installable === undefined ? {} : { installable: [...installable] }),
  };
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function manualTimers(): {
  readonly timers: UnitManifestsTimers;
  readonly scheduled: Array<{ readonly run: () => void; readonly ms: number }>;
  readonly cleared: unknown[];
} {
  const scheduled: Array<{ readonly run: () => void; readonly ms: number }> = [];
  const cleared: unknown[] = [];
  return {
    scheduled,
    cleared,
    timers: {
      setTimeout: (run, ms) => {
        scheduled.push({ run, ms });
        return scheduled.length;
      },
      clearTimeout: (handle) => {
        cleared.push(handle);
      },
    },
  };
}

function optionsOf(overrides: Partial<UnitManifestsOptions>): UnitManifestsOptions {
  return {
    readManifests: async () => payload([]),
    failureText: (response) => {
      const message = (response as { readonly error?: { readonly message?: unknown } } | null)?.error?.message;
      return typeof message === 'string' && message !== '' ? message : '读不到';
    },
    timeoutText: (ms) => `超时 ${String(ms)}`,
    ...overrides,
  };
}

describe('unit-manifests：清单读取生命周期与快照', () => {
  it('没读之前不算落定；读成（哪怕是空）或读失败都算落定', async () => {
    const fresh = createUnitManifests(optionsOf({}));
    expect(fresh.snapshot()).toEqual({ manifests: [], installable: null, settled: false, problem: null });

    const ok = createUnitManifests(optionsOf({ readManifests: async () => payload([]) }));
    ok.refresh();
    await flush();
    expect(ok.snapshot().settled).toBe(true);

    const failed = createUnitManifests(
      optionsOf({ readManifests: async () => ({ ok: false, error: { message: '了不得' } }) }),
    );
    failed.refresh();
    await flush();
    expect(failed.snapshot().settled).toBe(true);
    expect(failed.snapshot().problem).toEqual({ kind: 'error', message: '了不得' });
  });

  it('清单与 installable 落进快照；宿主没说 installable 就是 null', async () => {
    const withIds = createUnitManifests(
      optionsOf({ readManifests: async () => payload([manifest('panels'), manifest('issues')], ['issues']) }),
    );
    withIds.refresh();
    await flush();
    expect(withIds.snapshot().manifests.map((one) => one.id)).toEqual(['panels', 'issues']);
    expect([...(withIds.snapshot().installable ?? [])]).toEqual(['issues']);

    const withoutIds = createUnitManifests(
      optionsOf({ readManifests: async () => payload([manifest('panels')]) }),
    );
    withoutIds.refresh();
    await flush();
    expect(withoutIds.snapshot().installable).toBeNull();
  });

  it('★ 读失败保留旧值；重试读成后清掉 problem', async () => {
    let call = 0;
    const store = createUnitManifests(
      optionsOf({
        readManifests: async () => {
          call += 1;
          if (call === 1) return payload([manifest('issues')], ['issues']);
          if (call === 2) return { ok: false, error: { message: '503' } };
          return payload([manifest('issues'), manifest('panels')]);
        },
      }),
    );
    store.refresh();
    await flush();
    expect(store.snapshot().manifests.map((one) => one.id)).toEqual(['issues']);

    store.refresh();
    await flush();
    expect(store.snapshot().manifests.map((one) => one.id)).toEqual(['issues']);
    expect(store.snapshot().installable?.has('issues')).toBe(true);
    expect(store.snapshot().problem).toEqual({ kind: 'error', message: '503' });

    store.refresh();
    await flush();
    expect(store.snapshot().manifests.map((one) => one.id)).toEqual(['issues', 'panels']);
    expect(store.snapshot().problem).toBeNull();
  });

  it('★ 事实源只订阅一次：那一条事实一动就重读，别的不动不重读', async () => {
    let listener: (() => void) | undefined;
    let subscribeCalls = 0;
    let reads = 0;
    const store = createUnitManifests(
      optionsOf({
        subscribe: (next) => {
          subscribeCalls += 1;
          listener = next;
          return () => {};
        },
        readManifests: async () => {
          reads += 1;
          return payload([manifest('issues')]);
        },
      }),
    );
    store.refresh();
    await flush();
    expect(subscribeCalls).toBe(1);
    expect(reads).toBe(1);

    store.refresh();
    expect(subscribeCalls).toBe(1);
    await flush();
    expect(reads).toBe(2);

    listener?.();
    await flush();
    expect(reads).toBe(3);
  });

  it('★ 合并并发：一次读还在飞的时候又来了信号，只补读一次', async () => {
    const resolvers: Array<(value: UnitManifestsResponse) => void> = [];
    let reads = 0;
    const store = createUnitManifests(
      optionsOf({
        readManifests: () =>
          new Promise<UnitManifestsResponse>((resolve) => {
            reads += 1;
            resolvers.push(resolve);
          }),
      }),
    );
    store.refresh();
    store.refresh();
    store.refresh();
    expect(reads).toBe(1);

    resolvers[0]?.(payload([manifest('late')]));
    await flush();
    expect(reads).toBe(2);

    resolvers[1]?.(payload([manifest('late')]));
    await flush();
    expect(reads).toBe(2);
  });

  it('★ 清单一直不返回：有界超时到点登记成超时，并取消在飞的请求', async () => {
    const manual = manualTimers();
    let signal: AbortSignal | undefined;
    const store = createUnitManifests(
      optionsOf({
        timeoutMs: 15,
        timers: manual.timers,
        readManifests: (nextSignal) => {
          signal = nextSignal;
          return new Promise<UnitManifestsResponse>(() => {});
        },
      }),
    );
    store.refresh();
    expect(manual.scheduled[0]?.ms).toBe(15);

    manual.scheduled[0]?.run();
    await flush();

    expect(signal?.aborted).toBe(true);
    expect(store.snapshot().problem).toEqual({ kind: 'timeout', message: '超时 15' });
    expect(store.snapshot().settled).toBe(true);
    expect(manual.cleared).toHaveLength(1);
  });

  it('读抛错也登记成读失败（错误原文），不把异常抛给调用方', async () => {
    const store = createUnitManifests(
      optionsOf({
        readManifests: async () => {
          throw new Error('网络断了');
        },
      }),
    );
    store.refresh();
    await flush();
    expect(store.snapshot().problem).toEqual({ kind: 'error', message: '网络断了' });
  });

  it('订阅者能收到快照变化，退订后不再收到；订阅者报错不连累其它订阅者', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let call = 0;
    const store = createUnitManifests(
      optionsOf({
        readManifests: async () => {
          call += 1;
          return payload([manifest(`m${String(call)}`)]);
        },
      }),
    );
    const seen: string[] = [];
    store.subscribe(() => {
      throw new Error('坏掉的订阅者');
    });
    const off = store.subscribe(() => seen.push(store.snapshot().manifests[0]?.id ?? ''));
    store.refresh();
    await flush();
    expect(seen).toEqual(['m1']);

    off();
    store.refresh();
    await flush();
    expect(seen).toEqual(['m1']);
    expect(warn.mock.calls.length).toBeGreaterThan(0);
    warn.mockRestore();
  });
});
