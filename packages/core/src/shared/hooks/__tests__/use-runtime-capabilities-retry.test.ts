import { flushTicks } from '@dsh-workbench/shared/testing';
/* eslint-disable react-hooks/rules-of-hooks */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const cells = vi.hoisted(() => ({
  values: [] as unknown[],
  deps: [] as (readonly unknown[] | undefined)[],
  refs: [] as Array<{ current: unknown }>,
  pending: [] as (() => void)[],
  cursor: 0,
}));

vi.mock('react', () => {
  const useEffect = (effect: () => void, deps?: readonly unknown[]) => {
    const at = cells.cursor;
    cells.cursor += 1;
    const previous = cells.deps[at];
    const changed =
      previous === undefined ||
      deps === undefined ||
      deps.length !== previous.length ||
      deps.some((dep, index) => !Object.is(dep, previous[index]));
    cells.deps[at] = deps;
    if (changed) cells.pending.push(effect);
  };
  return {
    useState: (initial: unknown) => {
      const at = cells.cursor;
      cells.cursor += 1;
      if (!(at in cells.values)) {
        cells.values[at] = typeof initial === 'function' ? (initial as () => unknown)() : initial;
      }
      const set = (next: unknown): void => {
        cells.values[at] =
          typeof next === 'function' ? (next as (previous: unknown) => unknown)(cells.values[at]) : next;
      };
      return [cells.values[at], set];
    },
    useRef: (initial: unknown) => {
      const at = cells.cursor;
      cells.cursor += 1;
      if (cells.refs[at] === undefined) cells.refs[at] = { current: initial };
      return cells.refs[at];
    },
    useSyncExternalStore: (subscribe: (listener: () => void) => () => void, getSnapshot: () => unknown) => {
      useEffect(() => subscribe(() => {}), [subscribe]);
      return getSnapshot();
    },
    useEffect,
  };
});

const reads = vi.hoisted(() => {
  const calls: { resolve: (value: unknown) => void; reject: (error: unknown) => void }[] = [];
  function readRuntimeCapabilities(): Promise<unknown> {
    return new Promise((resolve, reject) => {
      calls.push({ resolve, reject });
    });
  }
  return { calls, readRuntimeCapabilities };
});

vi.mock('../data/runtime-queries', () => ({ readRuntimeCapabilities: reads.readRuntimeCapabilities }));

import type { HostSurface, RuntimeCapabilities, RuntimeProfile, RuntimeStatus } from '@dsh-workbench/shared';
import {
  createRuntimeCapabilitiesRuntime,
  hostSurfaceValue,
  installRuntimeCapabilitiesRuntime,
  runtimeProfileValue,
  useRuntimeCapabilities,
} from '../runtime/use-runtime-capabilities';

let active = createRuntimeCapabilitiesRuntime();
installRuntimeCapabilitiesRuntime(active);

const runtimeCapabilitiesValue = () => active.store.snapshot().capabilities;
const runtimeStatusesValue = () => active.store.snapshot().runtimes;

const CAPABILITIES: RuntimeCapabilities = { console: true, pluginMarket: true, browserBridge: true };

const PROFILE: RuntimeProfile = {
  label: 'Desktop',
  terms: {
    plugin: { zh: '插件', en: 'plugin' },
    pluginOf: { zh: '插件', en: 'plugin of' },
    pluginThing: { zh: '插件', en: 'plugin thing' },
    pluginArea: { zh: '插件区', en: 'plugin area' },
  },
  installHint: { zh: '装插件', en: 'install plugin' },
  diagnose: {},
};

const SURFACE: HostSurface = {
  deployment: 'desktop',
  hostOs: 'darwin',
  runtime: 'node',
  profile: 'desktop',
  capabilities: {
    pageDebug: true,
    siteExplore: true,
    recording: true,
    browserWake: true,
    selfUpdateCli: 'path-dsh',
    safeMode: false,
    fileManager: 'finder',
    moduleCommandSandbox: true,
  },
  restartHint: '',
  toolchain: {
    node: { source: 'path' },
    npm: { neededFor: 'runtime-install' },
    pnpm: { neededFor: 'workshop', expectedMajor: 10 },
  },
};

const RUNTIMES: Readonly<Record<string, RuntimeStatus>> = {
  opencli: { command: 'opencli', source: 'path', isolated: null },
};

function okPayload(): unknown {
  return { ok: true, capabilities: CAPABILITIES, runtimeProfile: PROFILE, surface: SURFACE, runtimes: RUNTIMES };
}

function errorEnvelope(): unknown {
  return { ok: false, error: { code: 'http', message: '宿主返回 HTTP 503' } };
}

function mount(): void {
  cells.values = [];
  cells.deps = [];
  cells.refs = [];
  cells.pending = [];
  cells.cursor = 0;
  useRuntimeCapabilities();
  const pending = cells.pending;
  cells.pending = [];
  for (const effect of pending) effect();
}
beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  reads.calls.length = 0;
  active = createRuntimeCapabilitiesRuntime();
  installRuntimeCapabilitiesRuntime(active);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('health 单次读失败之后', () => {
  it('★ 错误信封也算失败：2 秒后自动再读一次，成功落进 store', async () => {
    mount();
    expect(reads.calls).toHaveLength(1);

    reads.calls[0]?.resolve(errorEnvelope());
    await flushTicks();
    expect(runtimeCapabilitiesValue()).toBeUndefined();

    await vi.advanceTimersByTimeAsync(2_000);
    await flushTicks();
    expect(reads.calls).toHaveLength(2);

    reads.calls[1]?.resolve(okPayload());
    await flushTicks();
    expect(runtimeCapabilitiesValue()).toEqual(CAPABILITIES);
    expect(hostSurfaceValue()).toEqual(SURFACE);
    expect(runtimeProfileValue()).toEqual(PROFILE);
    expect(runtimeStatusesValue()).toEqual(RUNTIMES);

    await vi.advanceTimersByTimeAsync(60_000);
    await flushTicks();
    expect(reads.calls).toHaveLength(2);
  });

  it('★ 网络异常同样是失败：退避后再读，成功落进 store', async () => {
    mount();
    expect(reads.calls).toHaveLength(1);

    reads.calls[0]?.reject(new Error('Failed to fetch'));
    await flushTicks();
    expect(runtimeCapabilitiesValue()).toBeUndefined();

    await vi.advanceTimersByTimeAsync(2_000);
    await flushTicks();
    expect(reads.calls).toHaveLength(2);

    reads.calls[1]?.resolve(okPayload());
    await flushTicks();
    expect(runtimeCapabilitiesValue()).toEqual(CAPABILITIES);
  });

  it('★ 退避有上限：一共三次尝试，之后不再自己重试', async () => {
    mount();
    expect(reads.calls).toHaveLength(1);

    reads.calls[0]?.resolve(errorEnvelope());
    await flushTicks();
    await vi.advanceTimersByTimeAsync(2_000);
    await flushTicks();
    expect(reads.calls).toHaveLength(2);

    reads.calls[1]?.resolve(errorEnvelope());
    await flushTicks();
    await vi.advanceTimersByTimeAsync(2_000);
    await flushTicks();
    expect(reads.calls).toHaveLength(3);

    reads.calls[2]?.resolve(errorEnvelope());
    await flushTicks();
    await vi.advanceTimersByTimeAsync(60_000);
    await flushTicks();
    expect(reads.calls).toHaveLength(3);
    expect(runtimeCapabilitiesValue()).toBeUndefined();
  });

  it('★ 多个入口共享同一轮退避：整页不会各发各的 health', async () => {
    mount();
    mount();
    expect(reads.calls).toHaveLength(1);

    reads.calls[0]?.resolve(errorEnvelope());
    await flushTicks();
    await vi.advanceTimersByTimeAsync(2_000);
    await flushTicks();
    expect(reads.calls).toHaveLength(2);

    reads.calls[1]?.resolve(okPayload());
    await flushTicks();
    expect(runtimeCapabilitiesValue()).toEqual(CAPABILITIES);
    expect(reads.calls).toHaveLength(2);
  });

  it('★ 失败之后重置了「已经开过读」：新挂上的入口还能再发一次', async () => {
    mount();
    expect(reads.calls).toHaveLength(1);

    reads.calls[0]?.resolve(errorEnvelope());
    await flushTicks();
    mount();
    await flushTicks();
    expect(reads.calls).toHaveLength(2);

    reads.calls[1]?.resolve(okPayload());
    await flushTicks();
    expect(runtimeCapabilitiesValue()).toEqual(CAPABILITIES);
  });

  it('读到一次成功的之后不再重复发', async () => {
    mount();
    reads.calls[0]?.resolve(okPayload());
    await flushTicks();
    expect(runtimeCapabilitiesValue()).toEqual(CAPABILITIES);

    mount();
    await flushTicks();
    expect(reads.calls).toHaveLength(1);
  });
});
