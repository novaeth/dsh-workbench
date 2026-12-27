import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { SelfUpdateRequest } from '../../adapters/adapter-types.js';
import {
  markerBusyOf,
  markerConfirmedOf,
  markerRunnerGoneOf,
  markerTransitionOf,
  markerViewStateOf,
  markerWith,
  readSelfUpdateMarkerFile,
  writeSelfUpdateMarker,
} from '../release/self-update-marker.js';

const AT = '2026-11-10T12:00:00.000Z';
const TTL = 600_000;
const NOW = Date.parse('2026-11-10T12:00:00.000Z');

const REQUEST: SelfUpdateRequest = {
  dshHome: '/home/test',
  profile: 'desktop',
  pkg: '@dsh-workbench/core',
  from: '1.0.0',
  to: '2.0.0',
  pinned: true,
};

function markerFile(body: string | undefined): string {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-wb-marker-'));
  const file = join(dir, 'self-update.json');
  if (body !== undefined) writeFileSync(file, body);
  return file;
}

describe('读 marker 文件：只留认得的那几样', () => {
  it('★ 合法字段照读，migration / requirements / runtimeVersion 透传', () => {
    const file = markerFile(
      JSON.stringify({
        dshHome: '/home/test',
        profile: 'desktop',
        pkg: '@dsh-workbench/core',
        from: '1.0.0',
        to: '2.0.0',
        pinned: true,
        state: 'running',
        version: '1.0.0',
        at: AT,
        pid: 42,
        migration: true,
        requirements: { 'engines.dsh': '>=0.2.0' },
        runtimeVersion: '0.2.0',
        progress: { done: 2, total: 5, step: 'install' },
        phase: 'committed',
        committed: true,
        packages: ['@dsh-workbench/core', '@dsh-workbench/shared'],
      }),
    );
    expect(readSelfUpdateMarkerFile(file)).toEqual({
      dshHome: '/home/test',
      profile: 'desktop',
      pkg: '@dsh-workbench/core',
      from: '1.0.0',
      to: '2.0.0',
      pinned: true,
      state: 'running',
      version: '1.0.0',
      at: AT,
      pid: 42,
      migration: true,
      requirements: { 'engines.dsh': '>=0.2.0' },
      runtimeVersion: '0.2.0',
      progress: { done: 2, total: 5, step: 'install' },
      phase: 'committed',
      committed: true,
      packages: ['@dsh-workbench/core', '@dsh-workbench/shared'],
    });
  });

  it('★ 不认识的状态 / 原因 / failure / 进度丢掉，requirements 只留字符串值', () => {
    const file = markerFile(
      JSON.stringify({
        state: '外星状态',
        reason: '外星原因',
        failure: '外星失败',
        progress: { done: 9, total: 3, step: 'install' },
        requirements: { 'engines.dsh': '>=0.2.0', bad: 2 },
        migration: true,
        runtimeVersion: '0.2.0',
        packages: ['@a/b', 2, '@a/b', ''],
      }),
    );
    expect(readSelfUpdateMarkerFile(file)).toEqual({
      requirements: { 'engines.dsh': '>=0.2.0' },
      migration: true,
      runtimeVersion: '0.2.0',
      packages: ['@a/b'],
    });
  });

  it('进度校验：done/total 非法或 step 不认识都不算', () => {
    const bad = markerFile(JSON.stringify({ state: 'running', progress: { done: 0, total: 0, step: 'install' } }));
    expect(readSelfUpdateMarkerFile(bad)?.progress).toBeUndefined();
    const badStep = markerFile(JSON.stringify({ state: 'running', progress: { done: 1, total: 2, step: '没有' } }));
    expect(readSelfUpdateMarkerFile(badStep)?.progress).toBeUndefined();
    const ok = markerFile(JSON.stringify({ state: 'running', progress: { done: 2, total: 2, step: 'verify' } }));
    expect(readSelfUpdateMarkerFile(ok)?.progress).toEqual({ done: 2, total: 2, step: 'verify' });
  });

  it('没文件 / 坏 JSON / 不是对象 → undefined', () => {
    expect(readSelfUpdateMarkerFile(markerFile(undefined))).toBeUndefined();
    expect(readSelfUpdateMarkerFile(markerFile('not json'))).toBeUndefined();
    expect(readSelfUpdateMarkerFile(markerFile('null'))).toBeUndefined();
    expect(readSelfUpdateMarkerFile(markerFile('[]'))).toBeUndefined();
  });
});

describe('markerWith：只改提到的字段', () => {
  it('★ 未提到的 pid / progress / 请求字段原样留着', () => {
    const base = {
      ...REQUEST,
      state: 'running' as const,
      version: '1.0.0',
      at: AT,
      pid: 7,
      progress: { done: 1, total: 4, step: 'install' as const },
    };
    expect(markerWith(base, { at: '2026-11-10T12:01:00.000Z' })).toEqual({
      ...base,
      at: '2026-11-10T12:01:00.000Z',
    });
  });
});

describe('状态转移：下一份 marker 都从当前那份长出来', () => {
  it('★ start：请求整份落下，state running、version 是 from', () => {
    expect(markerTransitionOf({ kind: 'start', request: REQUEST, at: AT, migration: true })).toEqual({
      ...REQUEST,
      state: 'running',
      version: '1.0.0',
      at: AT,
      migration: true,
    });
  });

  it('★ runner：只加 pid，当前 marker 的进度与字段不丢', () => {
    const base = {
      state: 'running' as const,
      version: '1.0.0',
      at: AT,
      pid: 7,
      progress: { done: 1, total: 4, step: 'install' as const },
    };
    expect(markerTransitionOf({ kind: 'runner', marker: base, pid: 42 })).toEqual({ ...base, pid: 42 });
  });

  it('★ progress：写 progress 与 at，pid 不丢', () => {
    const base = { state: 'running' as const, version: '1.0.0', at: AT, pid: 42 };
    expect(
      markerTransitionOf({
        kind: 'progress',
        marker: base,
        progress: { done: 2, total: 4, step: 'verify' },
        at: '2026-11-10T12:02:00.000Z',
      }),
    ).toEqual({
      ...base,
      progress: { done: 2, total: 4, step: 'verify' },
      at: '2026-11-10T12:02:00.000Z',
    });
  });

  it('★ committed：pending-restart + phase/committed，保留 pid 与 progress', () => {
    const base = {
      state: 'running' as const,
      version: '1.0.0',
      at: AT,
      pid: 42,
      progress: { done: 4, total: 4, step: 'marker' as const },
    };
    expect(markerTransitionOf({ kind: 'committed', marker: base, version: '2.0.0', at: '2026-11-10T12:03:00.000Z' })).toEqual({
      ...base,
      state: 'pending-restart',
      version: '2.0.0',
      at: '2026-11-10T12:03:00.000Z',
      phase: 'committed',
      committed: true,
    });
  });

  it('★ failed：失败信息写上，version 回到 from，保留 pid 与 progress', () => {
    const base = {
      state: 'running' as const,
      version: '1.0.0',
      at: AT,
      pid: 42,
      progress: { done: 1, total: 4, step: 'install' as const },
    };
    expect(
      markerTransitionOf({
        kind: 'failed',
        marker: base,
        version: '1.0.0',
        at: '2026-11-10T12:04:00.000Z',
        failure: 'incompatible',
        requirements: { 'engines.dsh': '>=0.2.0' },
        runtimeVersion: '0.2.0',
      }),
    ).toEqual({
      ...base,
      state: 'failed',
      version: '1.0.0',
      reason: 'incomplete',
      at: '2026-11-10T12:04:00.000Z',
      failure: 'incompatible',
      requirements: { 'engines.dsh': '>=0.2.0' },
      runtimeVersion: '0.2.0',
    });
  });

  it('★ ok：只改 state / version / at；调用方显式给的 phase 与 committed 才写', () => {
    const base = {
      state: 'pending-restart' as const,
      version: '2.0.0',
      at: AT,
      pid: 42,
      progress: { done: 4, total: 4, step: 'marker' as const },
    };
    expect(markerTransitionOf({ kind: 'ok', marker: base, version: '2.0.0', at: '2026-11-10T12:05:00.000Z' })).toEqual({
      ...base,
      state: 'ok',
      at: '2026-11-10T12:05:00.000Z',
    });
    expect(
      markerTransitionOf({
        kind: 'ok',
        marker: base,
        version: '2.0.0',
        at: '2026-11-10T12:05:00.000Z',
        phase: 'committed',
        committed: true,
      }),
    ).toEqual({
      ...base,
      state: 'ok',
      at: '2026-11-10T12:05:00.000Z',
      phase: 'committed',
      committed: true,
    });
  });
});

describe('忙的判定：state + pid / TTL，同一套', () => {
  const alive = (pid: number): boolean => pid === 10;
  const busy = (marker: Parameters<typeof markerBusyOf>[0], at: number = NOW): boolean =>
    markerBusyOf(marker, { at, pidAlive: alive });

  it('★ running：有 pid 看 pid（死了就放行，不等 TTL）', () => {
    expect(busy({ state: 'running', pid: 10, at: AT })).toBe(true);
    expect(busy({ state: 'running', pid: 11, at: AT })).toBe(false);
  });

  it('★ running 无 pid：看 at 与 10 分钟 TTL，at 不可解析仍算忙', () => {
    expect(busy({ state: 'running', at: new Date(NOW - TTL + 1).toISOString() })).toBe(true);
    expect(busy({ state: 'running', at: new Date(NOW - TTL).toISOString() })).toBe(false);
    expect(busy({ state: 'running', at: '不是时间' })).toBe(true);
    expect(busy({ state: 'running' })).toBe(true);
  });

  it('★ queued 看 pid；其它状态与读不到都不忙', () => {
    expect(busy({ state: 'queued', pid: 10 })).toBe(true);
    expect(busy({ state: 'queued', pid: 11 })).toBe(false);
    expect(busy({ state: 'queued' })).toBe(false);
    expect(busy({ state: 'pending-restart', pid: 10 })).toBe(false);
    expect(busy({ state: 'ok' })).toBe(false);
    expect(busy({ state: 'failed' })).toBe(false);
    expect(busy(undefined)).toBe(false);
  });
});

describe('runner 死了没有：视图只读判断', () => {
  const alive = (pid: number): boolean => pid === 10;
  const gone = (marker: Parameters<typeof markerRunnerGoneOf>[0], at: number = NOW): boolean =>
    markerRunnerGoneOf(marker, { at, pidAlive: alive });

  it('★ running 有 pid：死了算 gone；没有 pid：超过 TTL 才算', () => {
    expect(gone({ state: 'running', pid: 11, at: AT })).toBe(true);
    expect(gone({ state: 'running', pid: 10, at: AT })).toBe(false);
    expect(gone({ state: 'running', at: new Date(NOW - TTL).toISOString() })).toBe(true);
    expect(gone({ state: 'running', at: new Date(NOW - TTL + 1).toISOString() })).toBe(false);
  });

  it('★ running 无 pid 且 at 缺 / 不可解析：不判死（老 marker 仍按 running 读）', () => {
    expect(gone({ state: 'running' })).toBe(false);
    expect(gone({ state: 'running', at: '不是时间' })).toBe(false);
    expect(gone({ state: 'pending-restart', pid: 11 })).toBe(false);
    expect(gone(undefined)).toBe(false);
  });
});

describe('视图 state 归一', () => {
  const alive = (pid: number): boolean => pid === 10;
  const viewState = (marker: Parameters<typeof markerViewStateOf>[0], runningVersion?: string): string | undefined =>
    markerViewStateOf(marker, { at: NOW, pidAlive: alive, runningVersion });

  it('★ runner 死了 failed，版本已生效 ok，否则保留 marker.state', () => {
    expect(viewState({ state: 'running', pid: 11, at: AT })).toBe('failed');
    expect(viewState({ state: 'pending-restart', version: '2.0.0' }, '2.0.0')).toBe('ok');
    expect(viewState({ state: 'pending-restart', version: '2.0.0' }, '1.0.0')).toBe('pending-restart');
    expect(viewState({ state: 'failed' })).toBe('failed');
    expect(viewState({})).toBeUndefined();
    expect(viewState(undefined)).toBeUndefined();
  });
});

describe('已生效判定：实际运行版本 === marker.version', () => {
  it('★ 只有 pending-restart 且版本相同才算', () => {
    expect(markerConfirmedOf({ state: 'pending-restart', version: '2.0.0' }, '2.0.0')).toBe(true);
    expect(markerConfirmedOf({ state: 'pending-restart', version: '2.0.0' }, '1.0.0')).toBe(false);
    expect(markerConfirmedOf({ state: 'pending-restart', version: '2.0.0' }, undefined)).toBe(false);
    expect(markerConfirmedOf({ state: 'pending-restart' }, '2.0.0')).toBe(false);
    expect(markerConfirmedOf({ state: 'running', version: '2.0.0' }, '2.0.0')).toBe(false);
    expect(markerConfirmedOf({ state: 'ok', version: '2.0.0' }, '2.0.0')).toBe(false);
    expect(markerConfirmedOf(undefined, '2.0.0')).toBe(false);
  });
});

describe('marker 写协议：读当前 → 回退 → 迁移 → 落盘', () => {
  it('★ 文件不在时用 fallback 做底，写出迁移后的整份 marker', () => {
    const file = markerFile(undefined);
    const fallback = { ...REQUEST, state: 'running' as const, version: '1.0.0', at: AT };
    const written = writeSelfUpdateMarker(
      file,
      { kind: 'committed', version: '2.0.0', at: '2026-11-10T12:05:00.000Z' },
      fallback,
    );
    expect(written).toMatchObject({ pkg: '@dsh-workbench/core', state: 'pending-restart', version: '2.0.0' });
    expect(readSelfUpdateMarkerFile(file)).toMatchObject({
      dshHome: '/home/test',
      profile: 'desktop',
      from: '1.0.0',
      to: '2.0.0',
      state: 'pending-restart',
      version: '2.0.0',
    });
  });

  it('★ 文件已在时以文件里的当前状态为底，fallback 只兜底', () => {
    const file = markerFile(JSON.stringify({ pkg: '@dsh-workbench/core', state: 'pending-restart', version: '2.0.0', at: AT }));
    writeSelfUpdateMarker(
      file,
      { kind: 'ok', version: '2.0.0', at: '2026-11-10T12:06:00.000Z' },
      { pkg: 'fallback-had-lost' },
    );
    expect(readSelfUpdateMarkerFile(file)).toMatchObject({ pkg: '@dsh-workbench/core', state: 'ok', version: '2.0.0' });
  });

  it('★ start 事件直接落请求里的起始状态', () => {
    const file = markerFile(undefined);
    writeSelfUpdateMarker(file, { kind: 'start', request: REQUEST, at: AT });
    expect(readSelfUpdateMarkerFile(file)).toMatchObject({ pkg: '@dsh-workbench/core', state: 'running', version: '1.0.0' });
  });

  it('★ runner / progress / failed 事件都带上当前 marker 的其他字段', () => {
    const file = markerFile(JSON.stringify({ ...REQUEST, state: 'running', version: '1.0.0', at: AT }));
    writeSelfUpdateMarker(file, { kind: 'progress', progress: { done: 1, total: 3, step: 'install' }, at: '2026-11-10T12:01:00.000Z' });
    expect(readSelfUpdateMarkerFile(file)).toMatchObject({ pkg: '@dsh-workbench/core', progress: { done: 1, total: 3, step: 'install' } });
    writeSelfUpdateMarker(file, { kind: 'failed', version: '1.0.0', at: '2026-11-10T12:02:00.000Z', failure: 'incompatible' });
    expect(readSelfUpdateMarkerFile(file)).toMatchObject({ pkg: '@dsh-workbench/core', state: 'failed', failure: 'incompatible' });
  });
});
