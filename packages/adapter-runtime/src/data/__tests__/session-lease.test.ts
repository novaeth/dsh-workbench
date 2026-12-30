import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  productWrite,
  type Seam,
  type SeamOutcome,
  type SeamRequest,
} from '@dsh-workbench/shared/host-internal/seam';
import type { QueueWaitEvent } from '../queue.js';
import { createSessionLease } from '../session-lease.js';

const DEAD_PID = 2147483646;

function outcome(): SeamOutcome {
  return {
    exitCode: 0,
    timedOut: false,
    aborted: false,
    stdout: { text: '', truncated: false },
    stderr: { text: '', truncated: false },
  };
}

function wordsOf(line: string): string[] {
  return [...line.matchAll(/'([^']*)'|(\S+)/g)].map((match) => match[1] ?? match[2] ?? '');
}

function sessionOf(line: string): string {
  const words = wordsOf(line);
  return words[words.length - 2] ?? '';
}

function harness(runOf?: (session: string, request: SeamRequest) => Promise<void> | void) {
  const requests: SeamRequest[] = [];
  const seam = {
    async run(request: SeamRequest): Promise<SeamOutcome> {
      requests.push(request);
      const session = sessionOf(request.command ?? '');
      if (runOf !== undefined) await runOf(session, request);
      return outcome();
    },
  } as unknown as Seam;
  return {
    seam,
    requests,
    closed: () => requests.map((request) => sessionOf(request.command ?? '')),
  };
}

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

afterEach(() => {
  vi.useRealTimers();
});

describe('会话租约 · 排队收尾', () => {
  it('排队超时后释放引用，后续写仍会关闭标签', async () => {
    const { seam, closed } = harness();
    const lease = createSessionLease({ seam, command: 'opencli', max: 8, idleMs: 0, queueWaitMs: 10 });
    const gate = deferred();
    const first = lease.guard('s', { write: false }, () => gate.promise);
    const timed = await lease.guard('s', { write: false }, async () => 'never');
    expect(timed).toEqual({
      kind: 'failed',
      result: { ok: false, error: { code: 'timeout', message: '排队太久，没轮到这次读', hint: '稍后重试' } },
    });
    gate.resolve(undefined);
    await first;
    const write = await lease.guard('s', { write: true }, async () => 'ok');
    expect(write).toEqual({ kind: 'done', value: 'ok' });
    expect(closed()).toEqual(['s']);
    await lease.dispose();
  });

  it('排队中取消也会收尾，后续写仍会关闭标签', async () => {
    const { seam, closed } = harness();
    const lease = createSessionLease({ seam, command: 'opencli', max: 8, idleMs: 0, queueWaitMs: 30_000 });
    const gate = deferred();
    const first = lease.guard('s', { write: false }, () => gate.promise);
    const controller = new AbortController();
    const second = lease.guard('s', { write: false, signal: controller.signal }, async () => 'never');
    controller.abort();
    const aborted = await second;
    expect(aborted).toEqual({
      kind: 'failed',
      result: { ok: false, error: { code: 'aborted', message: '已停止', pageCode: 'aborted' } },
    });
    gate.resolve(undefined);
    await first;
    await lease.guard('s', { write: true }, async () => 'ok');
    expect(closed()).toEqual(['s']);
    await lease.dispose();
  });

  it('同会话排队按先来后到依次执行', async () => {
    const { seam } = harness();
    const lease = createSessionLease({ seam, command: 'opencli', max: 8, idleMs: 0 });
    const gates = [deferred(), deferred(), deferred()];
    const started: number[] = [];
    const calls = gates.map((gate, index) =>
      lease.guard('s', { write: false }, async () => {
        started.push(index);
        await gate.promise;
        return index;
      }),
    );
    await tick();
    expect(started).toEqual([0]);
    gates[0]?.resolve(undefined);
    expect(await calls[0]).toEqual({ kind: 'done', value: 0 });
    await tick();
    expect(started).toEqual([0, 1]);
    gates[1]?.resolve(undefined);
    expect(await calls[1]).toEqual({ kind: 'done', value: 1 });
    await tick();
    expect(started).toEqual([0, 1, 2]);
    gates[2]?.resolve(undefined);
    expect(await calls[2]).toEqual({ kind: 'done', value: 2 });
    await lease.dispose();
  });

  it('每次 acquire 都通过 onQueue 回报等待与结果', async () => {
    const { seam } = harness();
    let clock = 100;
    const events: QueueWaitEvent[] = [];
    const lease = createSessionLease({
      seam,
      command: 'opencli',
      max: 8,
      idleMs: 0,
      now: () => clock,
      onQueue: (event) => events.push(event),
    });
    const gate = deferred();
    const first = lease.guard('s', { write: false }, () => gate.promise);
    await tick();
    const controller = new AbortController();
    const second = lease.guard('s', { write: false, signal: controller.signal }, async () => 'never');
    clock = 250;
    controller.abort();
    await second;
    expect(events).toContainEqual({ session: 's', waitedMs: 150, outcome: 'aborted' });
    expect(events).toContainEqual({ session: 's', waitedMs: 0, outcome: 'acquired' });
    gate.resolve(undefined);
    await first;
    await lease.dispose();
  });

  it('默认排队上限 30 秒', async () => {
    vi.useFakeTimers();
    const { seam } = harness();
    const lease = createSessionLease({ seam, command: 'opencli', max: 8, idleMs: 0 });
    const gate = deferred();
    const first = lease.guard('s', { write: false }, () => gate.promise);
    await vi.advanceTimersByTimeAsync(0);
    let settled = false;
    const second = lease.guard('s', { write: false }, async () => 'never').then((result) => {
      settled = true;
      return result;
    });
    await vi.advanceTimersByTimeAsync(29_999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await second).toEqual({
      kind: 'failed',
      result: { ok: false, error: { code: 'timeout', message: '排队太久，没轮到这次读', hint: '稍后重试' } },
    });
    gate.resolve(undefined);
    await first;
    await lease.dispose();
  });
});

describe('会话租约 · 忙状态与清理', () => {
  it('上限之内的会话一个都不关', async () => {
    const { seam, closed } = harness();
    const lease = createSessionLease({ seam, command: 'opencli', max: 2, idleMs: 0 });
    await lease.guard('a', { write: false }, async () => 1);
    await lease.guard('b', { write: false }, async () => 2);
    expect(closed()).toEqual([]);
    await lease.dispose();
  });

  it('超上限关掉最久没动的会话', async () => {
    const { seam, closed } = harness();
    const lease = createSessionLease({ seam, command: 'opencli', max: 2, idleMs: 0 });
    await lease.guard('a', { write: false }, async () => 1);
    await lease.guard('b', { write: false }, async () => 2);
    await lease.guard('a', { write: false }, async () => 3);
    await lease.guard('c', { write: false }, async () => 4);
    expect(closed()).toEqual(['b']);
    await lease.dispose();
  });

  it('正在读的会话不被 LRU 关掉，读完才回收别的', async () => {
    const { seam, closed } = harness();
    const lease = createSessionLease({ seam, command: 'opencli', max: 1, idleMs: 0 });
    const gate = deferred();
    const busy = lease.guard('busy', { write: false }, () => gate.promise);
    await tick();
    await lease.guard('other', { write: false }, async () => 1);
    expect(closed()).toEqual([]);
    gate.resolve(undefined);
    await busy;
    expect(closed()).toEqual(['other']);
    await lease.dispose();
  });

  it('在飞期间不被空闲回收，结束后才进入空闲', async () => {
    vi.useFakeTimers();
    const { seam, closed } = harness();
    const lease = createSessionLease({ seam, command: 'opencli', max: 8, idleMs: 100 });
    const gate = deferred();
    const running = lease.guard('s', { write: false }, () => gate.promise);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(250);
    expect(closed()).toEqual([]);
    gate.resolve(undefined);
    await running;
    await vi.advanceTimersByTimeAsync(250);
    expect(closed()).toEqual(['s']);
    await lease.dispose();
  });

  it('同一会话还有排队调用时不进入空闲', async () => {
    vi.useFakeTimers();
    const { seam, closed } = harness();
    const lease = createSessionLease({ seam, command: 'opencli', max: 8, idleMs: 100 });
    const firstGate = deferred();
    const secondGate = deferred();
    const first = lease.guard('s', { write: false }, () => firstGate.promise);
    await vi.advanceTimersByTimeAsync(0);
    const second = lease.guard('s', { write: false }, () => secondGate.promise);
    await vi.advanceTimersByTimeAsync(0);
    firstGate.resolve(undefined);
    await first;
    await vi.advanceTimersByTimeAsync(250);
    expect(closed()).toEqual([]);
    secondGate.resolve(undefined);
    await second;
    await vi.advanceTimersByTimeAsync(250);
    expect(closed()).toEqual(['s']);
    await lease.dispose();
  });

  it('hold 期间的会话不被空闲回收，结束时按写关闭', async () => {
    vi.useFakeTimers();
    const { seam, closed } = harness();
    const lease = createSessionLease({ seam, command: 'opencli', max: 8, idleMs: 100 });
    await lease.guard('s', { write: false }, async () => 1);
    const gate = deferred();
    const holding = lease.hold('s', () => gate.promise);
    await vi.advanceTimersByTimeAsync(250);
    expect(closed()).toEqual([]);
    gate.resolve(undefined);
    await holding;
    expect(closed()).toEqual(['s']);
    await lease.dispose();
  });

  it('默认空闲阈值 10 分钟', async () => {
    vi.useFakeTimers();
    const { seam, closed } = harness();
    const lease = createSessionLease({ seam, command: 'opencli', max: 8 });
    await lease.guard('s', { write: false }, async () => 1);
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000 - 1);
    expect(closed()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(closed()).toEqual(['s']);
    await lease.dispose();
  });
});

describe('会话租约 · 写后关闭', () => {
  it('最后结束的是读但前面写过 → 仍关闭标签且只关一次', async () => {
    const { seam, closed } = harness();
    const lease = createSessionLease({ seam, command: 'opencli', max: 8, idleMs: 0 });
    const writeGate = deferred();
    const readGate = deferred();
    const write = lease.guard('s', { write: true }, () => writeGate.promise);
    await tick();
    const read = lease.guard('s', { write: false }, () => readGate.promise);
    await tick();
    writeGate.resolve(undefined);
    await write;
    expect(closed()).toEqual([]);
    readGate.resolve(undefined);
    await read;
    expect(closed()).toEqual(['s']);
    await lease.dispose();
  });

  it('关闭命令按后台行、写意图、15 秒、尽力而为发送', async () => {
    const { seam, requests } = harness();
    const lease = createSessionLease({
      seam,
      command: 'opencli',
      max: 8,
      idleMs: 0,
      dialectOf: () => 'positional',
    });
    await lease.guard('workbench-write-a', { write: true }, async () => 1);
    expect(requests).toHaveLength(1);
    const request = requests[0];
    expect(request).toBeDefined();
    if (request === undefined) return;
    expect(request.timeoutMs).toBe(15_000);
    expect(request.bestEffort).toBe(true);
    expect(request.intent).toEqual(productWrite());
    expect(wordsOf(request.command ?? '')).toEqual(['opencli', 'browser', 'workbench-write-a', 'close']);
    await lease.dispose();
  });

  it('关闭失败吞掉，不影响调用结果', async () => {
    const seam = {
      async run(): Promise<SeamOutcome> {
        throw new Error('boom');
      },
    } as unknown as Seam;
    const lease = createSessionLease({ seam, command: 'opencli', max: 8, idleMs: 0 });
    expect(await lease.guard('s', { write: true }, async () => 7)).toEqual({ kind: 'done', value: 7 });
    await lease.dispose();
  });
});

describe('会话租约 · dispose 与进程登记', () => {
  it('dispose 关闭打开过的会话、移除本进程登记并可重复', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wb-lease-'));
    const { seam, closed } = harness();
    const lease = createSessionLease({ seam, command: 'opencli', max: 8, idleMs: 0, registryDir: dir });
    await lease.guard('workbench-read-a', { write: false }, async () => 1);
    await lease.guard('workbench-read-b', { write: false }, async () => 2);
    expect(readdirSync(dir)).toEqual([`${String(process.pid)}.json`]);
    await lease.dispose();
    expect(closed().sort()).toEqual(['workbench-read-a', 'workbench-read-b']);
    expect(readdirSync(dir)).toEqual([]);
    await lease.dispose();
    expect(closed()).toHaveLength(2);
  });

  it('启动时关闭死进程留下的会话并删掉其登记', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wb-lease-'));
    writeFileSync(
      join(dir, `${String(DEAD_PID)}.json`),
      JSON.stringify({ pid: DEAD_PID, sessions: ['workbench-read-a'] }),
    );
    const { seam, closed } = harness();
    const lease = createSessionLease({ seam, command: 'opencli', max: 8, idleMs: 0, registryDir: dir });
    await tick();
    expect(closed()).toEqual(['workbench-read-a']);
    expect(readdirSync(dir)).toEqual([]);
    await lease.dispose();
  });

  it('死进程清理跳过本进程刚登记的会话', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wb-lease-'));
    writeFileSync(
      join(dir, `${String(DEAD_PID)}.json`),
      JSON.stringify({ pid: DEAD_PID, sessions: ['first', 'target'] }),
    );
    const firstStarted = deferred();
    const firstGate = deferred();
    const { seam, closed } = harness(async (session) => {
      if (session === 'first') {
        firstStarted.resolve(undefined);
        await firstGate.promise;
      }
    });
    const lease = createSessionLease({ seam, command: 'opencli', max: 8, idleMs: 0, registryDir: dir });
    await firstStarted.promise;
    await lease.guard('target', { write: false }, async () => 1);
    firstGate.resolve(undefined);
    await tick();
    expect(closed()).toEqual(['first']);
    await lease.dispose();
    expect(closed()).toEqual(['first', 'target']);
  });
});
