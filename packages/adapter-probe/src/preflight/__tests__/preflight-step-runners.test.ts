import { describe, expect, it, vi } from 'vitest';
import { OPENCLI_SITE_SESSION_ENV, OPENCLI_WINDOW_ENV } from '@dsh-workbench/adapter-runtime';
import type {
  PreflightHostStanding,
  PreflightStep,
  PreflightStepId,
} from '@dsh-workbench/shared/host-internal/supply';
import type { ToolchainReport } from '../../toolchain/toolchain-probe.js';
import type { OpencliVersionVerdict } from '../../self-update/version/version-probe.js';
import type { BridgeVerdict } from '../preflight-bridge.js';
import type { DiyPresetVerdict } from '../diy-preset-health.js';
import {
  PREFLIGHT_STEP_RUNNERS,
  preflightEarlyStartsOf,
  type PreflightRunFacts,
  type PreflightRunnerCore,
  type PreflightStepInputs,
  type PreflightStepOutcome,
  type PreflightStepSeat,
  type PreflightStepTurn,
} from '../preflight-step-runners.js';
import { preflightStepOrder } from '../preflight-step-registry.js';

type HarnessOptions<K extends PreflightStepId> = {
  readonly skipped?: readonly PreflightStepId[];
  readonly previousSteps?: Partial<Record<PreflightStepId, PreflightStep>>;
} & Partial<Pick<PreflightStepInputs[K], Exclude<keyof PreflightStepInputs[K], keyof PreflightRunnerCore>>>;

interface HarnessState {
  readonly core: PreflightRunnerCore;
  readonly facts: PreflightRunFacts;
  readonly patches: Array<{ id: PreflightStepId; patch: Partial<PreflightStep> }>;
  readonly logs: Array<{ id: PreflightStepId; text: string }>;
  readonly drops: PreflightStepId[];
  readonly phases: string[];
  readonly execCalls: Array<{ stepId: PreflightStepId; commandLine: string; retry: string | undefined; env: Readonly<Record<string, string>> | undefined }>;
}

function defaultInputOf<K extends PreflightStepId>(
  id: K,
  state: HarnessState,
  previousSteps: Partial<Record<PreflightStepId, PreflightStep>>,
): PreflightStepInputs[K] {
  const { core, execCalls } = state;
  const input = (() => {
    switch (id) {
      case 'toolchain':
        return { ...core, probeToolchain: undefined };
      case 'runtime':
        return { ...core, runtimeCheck: undefined };
      case 'host':
        return { ...core, probeHost: undefined };
      case 'cli':
        return {
          ...core,
          withConsole: true,
          installCommand: 'npm i -g opencli',
          installed: undefined,
          installedNote: undefined,
          installedProblem: undefined,
          probeVersion: async () => verdictOf(),
          installOpencli: async () => ({ ok: true, detail: '' }),
        };
      case 'bridge':
        return {
          ...core,
          withBridge: true,
          extension: undefined,
          desktopBrowser: undefined,
          previous: (one: PreflightStepId) => previousSteps[one],
          bridgeIssues: () => [],
          probeBridge: async () => bridgeOf(),
          warmReads: () => [],
        };
      case 'diy':
        return { ...core, probeDiy: undefined, logger: undefined };
      case 'warm':
        return {
          ...core,
          withBridge: true,
          command: 'opencli',
          platform: 'darwin',
          warmReads: () => [],
          exec: async (stepId: PreflightStepId, commandLine: string, _timeoutMs: number, retry?: string, env?: Readonly<Record<string, string>>) => {
            execCalls.push({ stepId, commandLine, retry, env });
            return { kind: 'ok', stdout: '{}' };
          },
        };
      default:
        return core;
    }
  })();
  return input as unknown as PreflightStepInputs[K];
}

function harness<K extends PreflightStepId>(
  id: K,
  options: HarnessOptions<K> = {} as HarnessOptions<K>,
  shared?: HarnessState,
) {
  const { skipped = [], previousSteps = {}, ...rest } = options;
  let state = shared;
  if (state === undefined) {
    const patches: HarnessState['patches'] = [];
    const logs: HarnessState['logs'] = [];
    const drops: PreflightStepId[] = [];
    const phases: string[] = [];
    const execCalls: HarnessState['execCalls'] = [];
    const facts: PreflightRunFacts = {};
    const skipSet = new Set(skipped);
    const sink = {
      steps: [] as readonly PreflightStep[],
      patch: (stepId: PreflightStepId, patch: Partial<PreflightStep>) => {
        patches.push({ id: stepId, patch });
      },
      drop: (stepId: PreflightStepId) => {
        drops.push(stepId);
      },
    };
    const seatOf = (stepId: PreflightStepId): PreflightStepSeat => ({
      patch: (patch) => {
        patches.push({ id: stepId, patch });
      },
      drop: () => {
        drops.push(stepId);
      },
      log: (text) => {
        logs.push({ id: stepId, text });
      },
    });
    const core: PreflightRunnerCore = {
      facts,
      sink,
      skipped: (stepId) => skipSet.has(stepId),
      setPhase: (phase) => {
        phases.push(phase);
      },
      seat: seatOf,
    };
    state = { core, facts, patches, logs, drops, phases, execCalls };
  }
  const defaults = defaultInputOf(id, state, previousSteps);
  const ctx = { ...defaults, ...rest } as unknown as PreflightStepInputs[K];
  return { ...state, ctx };
}

function verdictOf(extra: Partial<OpencliVersionVerdict> = {}): OpencliVersionVerdict {
  return { ok: true, missing: false, detail: '2.0.2', stalled: false, ...extra };
}

function toolchainOf(extra: Partial<ToolchainReport> = {}): ToolchainReport {
  return { ok: true, detail: 'node 22 · npm 10 · pnpm 9', nodeMissing: false, npmMissing: false, pnpmProblem: false, ...extra };
}

function bridgeOf(extra: Partial<BridgeVerdict> = {}): BridgeVerdict {
  return { ok: true, detail: '桥接通了', issues: [], ...extra };
}

function diyOf(extra: Partial<DiyPresetVerdict> = {}): DiyPresetVerdict {
  return { ok: true, detail: '3 个预设可用', rows: [], ...extra };
}

async function turnOf<K extends PreflightStepId>(
  id: K,
  ctx: PreflightStepInputs[K],
  opened?: unknown,
): Promise<PreflightStepTurn> {
  return await PREFLIGHT_STEP_RUNNERS[id].settle(ctx, opened);
}

function deferredOf(turn: PreflightStepTurn): () => Promise<PreflightStepOutcome> {
  if (turn.kind !== 'deferred') throw new Error(`expected deferred, got ${turn.kind}`);
  return turn.settle;
}

describe('runner 表：7 个步骤各有一条，与走查顺序同集合', () => {
  it('键集合相等', () => {
    expect(Object.keys(PREFLIGHT_STEP_RUNNERS).sort()).toEqual([...preflightStepOrder()].sort());
    expect(Object.keys(PREFLIGHT_STEP_RUNNERS)).toHaveLength(7);
  });

  it('只有 diy 声明在 cli 门前起跑', () => {
    expect(preflightEarlyStartsOf('cli')).toEqual(['diy']);
    expect(preflightEarlyStartsOf('toolchain')).toEqual([]);
    expect(PREFLIGHT_STEP_RUNNERS.diy.openBefore).toBe('cli');
  });
});

describe('toolchain runner', () => {
  it('没配置也不该跑 → 直接 continue，不碰 steps', async () => {
    const h = harness('toolchain');
    const turn = await turnOf('toolchain', h.ctx);
    expect(turn).toEqual({ kind: 'continue' });
    expect(h.patches).toEqual([]);
    expect(h.phases).toEqual([]);
  });

  it('被跳过 → 不调 probe', async () => {
    const probeToolchain = vi.fn(async () => toolchainOf());
    const h = harness('toolchain', { probeToolchain, skipped: ['toolchain'] });
    expect(await turnOf('toolchain', h.ctx)).toEqual({ kind: 'continue' });
    expect(probeToolchain).not.toHaveBeenCalled();
    expect(h.patches).toEqual([]);
  });

  it('通过且缺 pnpm → 先 running 后 ok，日志里多一句警告，结果槽记下报告', async () => {
    const report = toolchainOf({ pnpmProblem: true, detail: 'node 22' });
    const h = harness('toolchain', { probeToolchain: async () => report });
    expect(await turnOf('toolchain', h.ctx)).toEqual({ kind: 'continue' });
    expect(h.patches).toEqual([
      { id: 'toolchain', patch: { status: 'running', action: 'node --version · npm --version · pnpm --version' } },
      { id: 'toolchain', patch: { status: 'ok', detail: 'node 22', action: undefined } },
    ]);
    expect(h.logs.map((one) => one.text)).toContain(
      '警告：没有找到可用的 pnpm。pnpm 是 dsh 的前置依赖；安装或更新模块时会失败。',
    );
    expect(h.phases).toEqual(['checking']);
    expect(h.facts.toolchain).toBe(report);
  });

  it('诊断行逐条落日志', async () => {
    const h = harness('toolchain', { probeToolchain: async () => toolchainOf({ diagnostics: ['找不到 node', 'PATH=…'] }) });
    await turnOf('toolchain', h.ctx);
    expect(h.logs.map((one) => one.text)).toEqual([
      'node 22 · npm 10 · pnpm 9',
      '找不到 node',
      'PATH=…',
    ]);
  });

  it('探测卡住 → halt 去 host', async () => {
    const h = harness('toolchain', { probeToolchain: async () => toolchainOf({ ok: false, stalled: true, detail: '没返回' }) });
    expect(await turnOf('toolchain', h.ctx)).toEqual({ kind: 'halt', failure: 'host', error: '没返回', guidance: 'host' });
  });

  it('宿主坏了 → halt 去 host', async () => {
    const h = harness('toolchain', { probeToolchain: async () => toolchainOf({ ok: false, hostBroken: true, detail: '宿主拒绝' }) });
    expect(await turnOf('toolchain', h.ctx)).toEqual({ kind: 'halt', failure: 'host', error: '宿主拒绝', guidance: 'host' });
  });

  it('只是缺东西 → halt 去 install', async () => {
    const h = harness('toolchain', { probeToolchain: async () => toolchainOf({ ok: false, detail: '没找到 node 与 pnpm' }) });
    expect(await turnOf('toolchain', h.ctx)).toEqual({
      kind: 'halt',
      failure: 'missing',
      error: '没找到 node 与 pnpm',
      guidance: 'install',
    });
  });

  it('probe 抛错 → 当成工具链探测未能启动，halt 去 install', async () => {
    const h = harness('toolchain', { probeToolchain: async () => Promise.reject(new Error('炸了')) });
    expect(await turnOf('toolchain', h.ctx)).toEqual({
      kind: 'halt',
      failure: 'missing',
      error: '工具链探测未能启动',
      guidance: 'install',
    });
    expect(h.patches[1]).toEqual({
      id: 'toolchain',
      patch: { status: 'failed', detail: '工具链探测未能启动', action: undefined },
    });
  });
});

describe('runtime runner', () => {
  it('通过 → 落 ok', async () => {
    const h = harness('runtime', { runtimeCheck: async () => ({ ok: true, detail: 'dsh 0.9.1' }) });
    expect(await turnOf('runtime', h.ctx)).toEqual({ kind: 'continue' });
    expect(h.logs).toEqual([
      { id: 'runtime', text: '> 检查运行环境' },
      { id: 'runtime', text: 'dsh 0.9.1' },
    ]);
    expect(h.patches).toEqual([
      { id: 'runtime', patch: { status: 'running' } },
      { id: 'runtime', patch: { status: 'ok', detail: 'dsh 0.9.1', action: undefined } },
    ]);
  });

  it('不通过 → halt 去 install', async () => {
    const h = harness('runtime', { runtimeCheck: async () => ({ ok: false, detail: 'dsh 太旧' }) });
    expect(await turnOf('runtime', h.ctx)).toEqual({
      kind: 'halt',
      failure: 'missing',
      error: 'dsh 太旧',
      guidance: 'install',
    });
  });

  it('runtimeCheck 抛错 → 把报错当 detail 再 halt', async () => {
    const h = harness('runtime', { runtimeCheck: async () => Promise.reject(new Error('读不到版本')) });
    expect(await turnOf('runtime', h.ctx)).toEqual({
      kind: 'halt',
      failure: 'missing',
      error: '读不到版本',
      guidance: 'install',
    });
  });

  it('被跳过 → 不调 runtimeCheck', async () => {
    const runtimeCheck = vi.fn(async () => ({ ok: true, detail: '' }));
    const h = harness('runtime', { runtimeCheck, skipped: ['runtime'] });
    expect(await turnOf('runtime', h.ctx)).toEqual({ kind: 'continue' });
    expect(runtimeCheck).not.toHaveBeenCalled();
  });
});

describe('host runner', () => {
  it('没有 standing → drop 掉 host 步', async () => {
    const h = harness('host');
    expect(await turnOf('host', h.ctx)).toEqual({ kind: 'continue' });
    expect(h.drops).toEqual(['host']);
    expect(h.facts.host).toEqual({});
  });

  it('版本落后 → 落 warn，gap 与 facts 记进结果槽', async () => {
    const standing: PreflightHostStanding = {
      tier: 'older',
      runtime: 'dsh 0.8.0',
      verified: '0.9.1',
      command: 'dsh upgrade',
      facts: { version: '0.8.0' },
    };
    const h = harness('host', { probeHost: () => standing });
    expect(await turnOf('host', h.ctx)).toEqual({ kind: 'continue' });
    expect(h.patches).toEqual([
      { id: 'host', patch: { status: 'warn', detail: 'dsh 0.8.0', command: 'dsh upgrade' } },
    ]);
    expect(h.facts.host).toEqual({ gap: standing, facts: { version: '0.8.0' } });
  });

  it('被跳过也照常落座', async () => {
    const h = harness('host', { probeHost: () => ({ tier: 'ok', facts: { version: '0.9.1' } }), skipped: ['host'] });
    await turnOf('host', h.ctx);
    expect(h.facts.host).toEqual({ facts: { version: '0.9.1' } });
  });
});

describe('cli runner', () => {
  it('没有控制台或跳过 → 不动', async () => {
    const a = harness('cli', { withConsole: false, skipped: ['cli'] });
    expect(await turnOf('cli', a.ctx)).toEqual({ kind: 'continue' });
    expect(a.patches).toEqual([]);
  });

  it('版本合格 → running(check) → 探测前日志 → ok', async () => {
    const h = harness('cli', {
      installed: () => true,
      installedNote: () => '1.8.8',
      probeVersion: async () => verdictOf({ detail: '2.0.2' }),
    });
    expect(await turnOf('cli', h.ctx)).toEqual({ kind: 'continue' });
    expect(h.patches).toEqual([
      { id: 'cli', patch: { task: 'check', status: 'running' } },
      { id: 'cli', patch: { task: undefined, status: 'ok', detail: '2.0.2' } },
    ]);
    expect(h.logs[0]).toEqual({ id: 'cli', text: '> 自检隔离运行时：在（1.8.8）（探测前）' });
  });

  it('不在磁盘上 → 探测前日志带上问题描述', async () => {
    const h = harness('cli', {
      installed: () => false,
      installedProblem: () => '没找到',
      probeVersion: async () => verdictOf(),
    });
    await turnOf('cli', h.ctx);
    expect(h.logs[0]).toEqual({ id: 'cli', text: '> 自检隔离运行时：不在（没找到）（探测前）' });
  });

  it('版本要装且装失败 → halt 由 cliRepair 给分类，phase 走过 installing', async () => {
    const h = harness('cli', {
      probeVersion: async () => verdictOf({ ok: false, missing: true, detail: 'opencli: not found' }),
      installOpencli: async () => ({ ok: false, detail: 'npm 下载失败' }),
    });
    const turn = await turnOf('cli', h.ctx);
    expect(turn.kind).toBe('halt');
    expect(h.phases).toEqual(['installing']);
    expect(h.patches).toContainEqual({
      id: 'cli',
      patch: { status: 'running', task: 'install', command: 'npm i -g opencli' },
    });
  });

  it('版本方案给 host 指引 → halt 一律去 host', async () => {
    const h = harness('cli', {
      probeVersion: async () => verdictOf({ ok: false, stalled: true, detail: '没返回' }),
    });
    expect(await turnOf('cli', h.ctx)).toEqual({ kind: 'halt', failure: 'host', error: '没返回', guidance: 'host' });
  });
});

describe('bridge runner', () => {
  it('open 写 running；跳过时不 open', async () => {
    const h = harness('bridge');
    PREFLIGHT_STEP_RUNNERS.bridge.open?.(h.ctx);
    expect(h.patches).toEqual([{ id: 'bridge', patch: { status: 'running', action: '检查浏览器通道' } }]);
    expect(PREFLIGHT_STEP_RUNNERS.bridge.openBefore).toBeUndefined();
  });

  it('卡住 → 落 failed 再 halt 去 host', async () => {
    const h = harness('bridge', { probeBridge: async () => bridgeOf({ ok: false, detail: '没返回', issues: ['unknown'], stalled: true }) });
    expect(await turnOf('bridge', h.ctx)).toEqual({ kind: 'halt', failure: 'host', error: '没返回', guidance: 'host' });
    expect(h.patches).toEqual([{ id: 'bridge', patch: { status: 'failed', detail: '没返回', action: undefined } }]);
  });

  it('通过且没有偏差 → ok，extensionIncompatible 为 false', async () => {
    const bridge = bridgeOf({ command: undefined });
    const h = harness('bridge', { probeBridge: async () => bridge });
    expect(await turnOf('bridge', h.ctx)).toEqual({ kind: 'continue' });
    expect(h.patches).toEqual([{ id: 'bridge', patch: { status: 'ok', detail: '桥接通了', action: undefined } }]);
    expect(h.facts.bridge).toBe(bridge);
    expect(h.facts.extensionIncompatible).toBe(false);
  });

  it('扩展版本落后 → warn，detail 把偏差拼在后头', async () => {
    const h = harness('bridge', {
      extension: { dir: '/ext', version: '2.0.0' },
      probeBridge: async () => bridgeOf({ facts: { extension: '1.0.0' } }),
    });
    await turnOf('bridge', h.ctx);
    expect(h.patches).toEqual([
      {
        id: 'bridge',
        patch: { status: 'warn', detail: '桥接通了 · 浏览器扩展是 v1.0.0，工作台需要 v2.0.0', action: undefined },
      },
    ]);
  });

  it('扩展不兼容 → failed 而不是 warn', async () => {
    const h = harness('bridge', { probeBridge: async () => bridgeOf({ ok: false, detail: '扩展太老', issues: ['extension-incompatible'] }) });
    await turnOf('bridge', h.ctx);
    expect(h.patches).toEqual([{ id: 'bridge', patch: { status: 'failed', detail: '扩展太老', action: undefined } }]);
    expect(h.facts.extensionIncompatible).toBe(true);
  });

  it('不通但能预热救回来 → 返回 deferred，没落地前不写终态', async () => {
    const first = bridgeOf({ ok: false, detail: 'daemon 不在', issues: ['daemon'], command: 'opencli daemon start' });
    const again = bridgeOf({ ok: true, detail: '桥接通了', command: undefined });
    const probeBridge = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(again);
    const h = harness('bridge', { probeBridge, warmReads: () => [['demo', 'issues']] });
    const turn = await turnOf('bridge', h.ctx);
    expect(turn.kind).toBe('deferred');
    expect(h.patches).toEqual([]);
    const outcome = await deferredOf(turn)();
    expect(outcome).toEqual({ kind: 'continue' });
    expect(probeBridge).toHaveBeenCalledTimes(2);
    expect(h.patches).toEqual([{ id: 'bridge', patch: { status: 'ok', detail: '桥接通了', action: undefined, command: undefined } }]);
    expect(h.facts.bridge).toBe(again);
  });

  it('通道不通且不能预热 → 直接 warn，并交出修法命令', async () => {
    const h = harness('bridge', {
      probeBridge: async () => bridgeOf({ ok: false, detail: '扩展没开', issues: ['extension'], command: 'opencli doctor --fix' }),
    });
    expect(await turnOf('bridge', h.ctx)).toEqual({ kind: 'continue' });
    expect(h.patches).toEqual([
      {
        id: 'bridge',
        patch: { status: 'warn', detail: '扩展没开', action: undefined, command: 'opencli doctor --fix' },
      },
    ]);
  });

  it('跳过时沿用上一份快照拼结论，不再探测', async () => {
    const probeBridge = vi.fn(async () => bridgeOf());
    const h = harness('bridge', {
      probeBridge,
      skipped: ['bridge'],
      previousSteps: { bridge: { id: 'bridge', status: 'ok', detail: '上次通了' } },
    });
    expect(await turnOf('bridge', h.ctx)).toEqual({ kind: 'continue' });
    expect(probeBridge).not.toHaveBeenCalled();
    expect(h.patches).toEqual([{ id: 'bridge', patch: { status: 'ok', detail: '上次通了', action: undefined } }]);
  });

  it('没过桥接能力 → 当通过，不动', async () => {
    const probeBridge = vi.fn(async () => bridgeOf());
    const h = harness('bridge', { probeBridge, withBridge: false });
    expect(await turnOf('bridge', h.ctx)).toEqual({ kind: 'continue' });
    expect(probeBridge).not.toHaveBeenCalled();
    expect(h.facts.bridge?.ok).toBe(true);
  });
});

describe('diy runner', () => {
  it('open 起探并写 running；没配置则什么都不做', async () => {
    const h = harness('diy');
    expect(PREFLIGHT_STEP_RUNNERS.diy.open?.(h.ctx)).toBeUndefined();
    expect(h.patches).toEqual([]);
  });

  it('没起过或跳过 → 不排进延迟表', async () => {
    const h = harness('diy', { probeDiy: async () => undefined });
    expect(await turnOf('diy', h.ctx, undefined)).toEqual({ kind: 'continue' });
    const skipped = harness('diy', { probeDiy: async () => undefined, skipped: ['diy'] });
    expect(await turnOf('diy', skipped.ctx, Promise.resolve(diyOf()))).toEqual({ kind: 'continue' });
  });

  it('起探写 running，结论排进延迟表', async () => {
    const h = harness('diy', { probeDiy: async () => diyOf() });
    const opened = PREFLIGHT_STEP_RUNNERS.diy.open?.(h.ctx);
    expect(h.patches).toEqual([{ id: 'diy', patch: { status: 'running' } }]);
    const turn = await turnOf('diy', h.ctx, opened);
    expect(turn.kind).toBe('deferred');
    expect(h.patches).toHaveLength(1);
  });

  it('deferred 落定：没有结论 → drop 掉 diy 步', async () => {
    const h = harness('diy', { probeDiy: async () => undefined });
    const opened = PREFLIGHT_STEP_RUNNERS.diy.open?.(h.ctx);
    const turn = await turnOf('diy', h.ctx, opened);
    expect(await deferredOf(turn)()).toEqual({ kind: 'continue' });
    expect(h.drops).toEqual(['diy']);
    expect(h.facts.diy).toBeUndefined();
  });

  it('deferred 落定：通过 → 落 ok', async () => {
    const h = harness('diy', { probeDiy: async () => diyOf({ detail: '3 个预设可用' }) });
    const opened = PREFLIGHT_STEP_RUNNERS.diy.open?.(h.ctx);
    const turn = await turnOf('diy', h.ctx, opened);
    expect(await deferredOf(turn)()).toEqual({ kind: 'continue' });
    expect(h.patches).toEqual([
      { id: 'diy', patch: { status: 'running' } },
      { id: 'diy', patch: { status: 'ok', detail: '3 个预设可用' } },
    ]);
  });

  it('宿主 dsh 旧 → gap 归为 older-dsh 并带上升级命令', async () => {
    const hostHarness = harness('host', {
      probeHost: () => ({ tier: 'older', runtime: 'dsh 0.8.0', verified: '0.9.1' }),
    });
    await turnOf('host', hostHarness.ctx);
    const h = harness(
      'diy',
      { probeDiy: async () => diyOf({ ok: false, rows: ['a'], detail: '预设缺字段' }) },
      hostHarness,
    );
    const opened = PREFLIGHT_STEP_RUNNERS.diy.open?.(h.ctx);
    const turn = await turnOf('diy', h.ctx, opened);
    await deferredOf(turn)();
    expect(h.facts.diy?.kind).toBe('older-dsh');
    expect(h.facts.diy?.command).toBeTruthy();
  });
});

describe('warm runner', () => {
  it('没过桥接能力或没有声明要预热 → 不动', async () => {
    const h = harness('warm', { withBridge: false, warmReads: () => [['demo', 'issues']] });
    expect(await turnOf('warm', h.ctx)).toEqual({ kind: 'continue' });
    const noReads = harness('warm', { warmReads: () => [] });
    expect(await turnOf('warm', noReads.ctx)).toEqual({ kind: 'continue' });
    expect(h.patches).toEqual([]);
  });

  it('桥接通不了且不是能预热的毛病 → 落 warn，不碰桥接座', async () => {
    const bridge = harness('bridge', {
      probeBridge: async () => bridgeOf({ ok: false, detail: '扩展太老', issues: ['extension-incompatible'] }),
    });
    await turnOf('bridge', bridge.ctx, undefined);
    const h = harness('warm', { warmReads: () => [['demo', 'issues']] }, bridge);
    h.patches.length = 0;
    expect(await turnOf('warm', h.ctx)).toEqual({ kind: 'continue' });
    expect(h.patches).toEqual([{ id: 'warm', patch: { status: 'warn', detail: '' } }]);
    expect(h.execCalls).toHaveLength(0);
  });

  it('桥接可预热 → 每个站点一条读命令（safe 重试 + 预热环境），全成 ok 带站点数', async () => {
    const reads = (): readonly (readonly string[])[] => [
      ['demo', 'issues'],
      ['inventory', 'enterprises'],
    ];
    const h = harness('warm', { warmReads: reads });
    expect(await turnOf('warm', h.ctx)).toEqual({ kind: 'continue' });
    expect(h.patches).toEqual([
      { id: 'warm', patch: { status: 'running', action: '预热浏览器站点' } },
      { id: 'warm', patch: { status: 'ok', detail: '2', action: undefined } },
    ]);
    expect(h.execCalls).toHaveLength(2);
    expect(h.execCalls[0]?.stepId).toBe('warm');
    expect(h.execCalls[0]?.retry).toBe('safe');
    expect(h.execCalls[0]?.env).toEqual({ ...OPENCLI_WINDOW_ENV, ...OPENCLI_SITE_SESSION_ENV });
    expect(h.logs).toEqual([]);
  });

  it('有站点读失败 → 落 warn，detail 列出失败站点', async () => {
    const reads = (): readonly (readonly string[])[] => [
      ['demo', 'issues'],
      ['inventory', 'enterprises', '--pageSize', '1'],
    ];
    let index = 0;
    const h = harness('warm', {
      warmReads: reads,
      exec: async () => {
        index += 1;
        return index === 2
          ? { kind: 'nonzero', detail: '权限不够' }
          : { kind: 'ok', stdout: '{}' };
      },
    });
    await turnOf('warm', h.ctx);
    expect(h.patches[1]).toEqual({
      id: 'warm',
      patch: { status: 'warn', detail: 'inventory enterprises --pageSize 1', action: undefined },
    });
  });

  it('warm 不写桥接座', async () => {
    const bridge = harness('bridge');
    await turnOf('bridge', bridge.ctx, undefined);
    const bridgePatchCount = bridge.patches.filter((one) => one.id === 'bridge').length;
    const h = harness('warm', { warmReads: () => [['demo', 'issues']] }, bridge);
    await turnOf('warm', h.ctx);
    expect(bridge.patches.filter((one) => one.id === 'bridge')).toHaveLength(bridgePatchCount);
  });
});