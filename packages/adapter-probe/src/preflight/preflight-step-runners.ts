import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import { WARM_TIMEOUT_MS } from '@dsh-workbench/shared/host-internal/runtime';
import {
  type PreflightDiyGap,
  type PreflightFailure,
  type PreflightGuidance,
  type PreflightHostStanding,
  type PreflightStep,
  type PreflightStepId,
} from '@dsh-workbench/shared/host-internal/supply';
import { OPENCLI_SITE_SESSION_ENV, OPENCLI_WINDOW_ENV, opencliCommandLine } from '@dsh-workbench/adapter-runtime';
import type { PreflightBridgeIssue } from '../runtime/bridge-report.js';
import type { DesktopBrowser } from '../runtime/browser-wake.js';
import type { OpencliVersionVerdict } from '../self-update/version/version-probe.js';
import type { ToolchainReport } from '../toolchain/toolchain-probe.js';
import { PNPM_MISSING_WARNING } from '../toolchain/runtime-seed.js';
import { cliRepairOf } from './cli-repair.js';
import type { DiyPresetVerdict } from './diy-preset-health.js';
import { canWarm, extensionDriftOf, type BridgeExec, type BridgeVerdict } from './preflight-bridge.js';
import type { ExtensionTarget } from './preflight-extension.js';
import { settleDiyStep, settleHostStep, type SettledHost, type StepSink } from './preflight-steps.js';

const WARM_ENV: Readonly<Record<string, string>> = { ...OPENCLI_WINDOW_ENV, ...OPENCLI_SITE_SESSION_ENV };

export interface PreflightStepSeat {
  patch(patch: Partial<PreflightStep>): void;
  drop(): void;
  log(text: string): void;
}

export interface PreflightRunFacts {
  toolchain?: ToolchainReport | undefined;
  host?: SettledHost | undefined;
  bridge?: BridgeVerdict | undefined;
  extensionIncompatible?: boolean | undefined;
  diy?: PreflightDiyGap | undefined;
}

export interface PreflightRunnerCore {
  readonly facts: PreflightRunFacts;
  readonly sink: StepSink;
  seat(id: PreflightStepId): PreflightStepSeat;
  skipped(id: PreflightStepId): boolean;
  setPhase(phase: 'checking' | 'installing'): void;
}

export interface PreflightToolchainInput extends PreflightRunnerCore {
  readonly probeToolchain: (() => Promise<ToolchainReport>) | undefined;
}

export interface PreflightRuntimeInput extends PreflightRunnerCore {
  readonly runtimeCheck: (() => Promise<{ ok: boolean; detail: string }>) | undefined;
}

export interface PreflightHostInput extends PreflightRunnerCore {
  readonly probeHost: (() => PreflightHostStanding | undefined) | undefined;
}

export interface PreflightCliInput extends PreflightRunnerCore {
  readonly withConsole: boolean;
  readonly installCommand: string;
  readonly installed: (() => boolean) | undefined;
  readonly installedNote: (() => string | undefined) | undefined;
  readonly installedProblem: (() => string | undefined) | undefined;
  readonly probeVersion: () => Promise<OpencliVersionVerdict>;
  readonly installOpencli: () => Promise<{ ok: boolean; detail: string }>;
}

export interface PreflightBridgeInput extends PreflightRunnerCore {
  readonly withBridge: boolean;
  readonly extension: ExtensionTarget | undefined;
  readonly desktopBrowser: DesktopBrowser | undefined;
  readonly previous: (id: PreflightStepId) => PreflightStep | undefined;
  readonly bridgeIssues: () => readonly PreflightBridgeIssue[];
  readonly probeBridge: () => Promise<BridgeVerdict>;
  readonly warmReads: () => readonly (readonly string[])[];
}

export interface PreflightDiyInput extends PreflightRunnerCore {
  readonly probeDiy: (() => Promise<DiyPresetVerdict | undefined>) | undefined;
  readonly logger: { warn?(message: string): void } | undefined;
}

export interface PreflightWarmInput extends PreflightRunnerCore {
  readonly withBridge: boolean;
  readonly command: string;
  readonly platform: NodeJS.Platform | undefined;
  readonly warmReads: () => readonly (readonly string[])[];
  exec(
    stepId: PreflightStepId,
    commandLine: string,
    timeoutMs: number,
    retry?: 'safe' | 'never',
    env?: Readonly<Record<string, string>>,
  ): Promise<BridgeExec>;
}

export interface PreflightStepInputs {
  readonly toolchain: PreflightToolchainInput;
  readonly runtime: PreflightRuntimeInput;
  readonly host: PreflightHostInput;
  readonly cli: PreflightCliInput;
  readonly bridge: PreflightBridgeInput;
  readonly diy: PreflightDiyInput;
  readonly warm: PreflightWarmInput;
}

export type PreflightStepOutcome =
  | { readonly kind: 'continue' }
  | {
      readonly kind: 'halt';
      readonly failure: PreflightFailure;
      readonly error: string;
      readonly guidance: PreflightGuidance;
    };

export type PreflightStepTurn =
  | PreflightStepOutcome
  | { readonly kind: 'deferred'; readonly settle: () => Promise<PreflightStepOutcome> };

export interface PreflightStepRunner<I extends PreflightRunnerCore> {
  readonly openBefore?: PreflightStepId | undefined;
  open?(input: I): unknown;
  settle(input: I, opened: unknown): PreflightStepTurn | Promise<PreflightStepTurn>;
}

export type PreflightStepRunnerMap = {
  readonly [K in PreflightStepId]: PreflightStepRunner<PreflightStepInputs[K]>;
};

const CONTINUE: PreflightStepOutcome = { kind: 'continue' };

function halt(failure: PreflightFailure, error: string, guidance: PreflightGuidance): PreflightStepOutcome {
  return { kind: 'halt', failure, error, guidance };
}

const toolchainRunner: PreflightStepRunner<PreflightToolchainInput> = {
  async settle(ctx) {
    if (ctx.skipped('toolchain') || ctx.probeToolchain === undefined) return CONTINUE;
    const seat = ctx.seat('toolchain');
    const started = ctx.probeToolchain();
    seat.patch({ status: 'running', action: 'node --version · npm --version · pnpm --version' });
    const toolchain = await started.catch(
      (): ToolchainReport => ({
        ok: false,
        detail: '工具链探测未能启动',
        nodeMissing: true,
        npmMissing: true,
        pnpmProblem: true,
        stalled: false,
      }),
    );
    ctx.facts.toolchain = toolchain;
    if (toolchain.detail.trim() !== '') seat.log(toolchain.detail);
    for (const line of toolchain.diagnostics ?? []) seat.log(line);
    ctx.setPhase('checking');
    seat.patch({ status: toolchain.ok ? 'ok' : 'failed', detail: toolchain.detail, action: undefined });
    if (!toolchain.ok) {
      if (toolchain.stalled === true || toolchain.hostBroken === true) return halt('host', toolchain.detail, 'host');
      return halt('missing', toolchain.detail, 'install');
    }
    if (toolchain.pnpmProblem) {
      seat.log(PNPM_MISSING_WARNING);
    }
    return CONTINUE;
  },
};

const runtimeRunner: PreflightStepRunner<PreflightRuntimeInput> = {
  async settle(ctx) {
    if (ctx.skipped('runtime') || ctx.runtimeCheck === undefined) return CONTINUE;
    const seat = ctx.seat('runtime');
    seat.log('> 检查运行环境');
    seat.patch({ status: 'running' });
    const verdict = await ctx.runtimeCheck().catch((error: unknown) => ({
      ok: false,
      detail: messageOf(error),
    }));
    if (verdict.detail.trim() !== '') seat.log(verdict.detail);
    seat.patch({ status: verdict.ok ? 'ok' : 'failed', detail: verdict.detail, action: undefined });
    if (!verdict.ok) return halt('missing', verdict.detail, 'install');
    return CONTINUE;
  },
};

const hostRunner: PreflightStepRunner<PreflightHostInput> = {
  settle(ctx) {
    ctx.facts.host = settleHostStep(ctx.probeHost?.(), ctx.sink);
    return CONTINUE;
  },
};

const cliRunner: PreflightStepRunner<PreflightCliInput> = {
  async settle(ctx) {
    if (ctx.skipped('cli') || !ctx.withConsole) return CONTINUE;
    const seat = ctx.seat('cli');
    const cliStep = (patch: Partial<PreflightStep>): void => {
      seat.patch({ task: undefined, ...patch });
    };
    cliStep({ status: 'running', task: 'check' });
    const onDisk = ctx.installed?.() === true;
    const note = onDisk ? ctx.installedNote?.() : ctx.installedProblem?.();
    seat.log(`> 自检隔离运行时：${onDisk ? '在' : '不在'}${note === undefined ? '' : `（${note}）`}（探测前）`);
    const repair = await cliRepairOf({
      probe: () => ctx.probeVersion(),
      install: () => ctx.installOpencli(),
      npmMissing: ctx.facts.toolchain?.npmMissing === true,
      installCommand: ctx.installCommand,
      emit: {
        phase: (phase) => {
          ctx.setPhase(phase);
        },
        step: (patch) => {
          cliStep(patch);
        },
        log: (line) => {
          seat.log(line);
        },
      },
    });
    if (repair.failure !== undefined) {
      if (repair.failure.guidance === 'host') return halt('host', repair.failure.error, 'host');
      return halt(repair.failure.failure, repair.failure.error, repair.failure.guidance);
    }
    return CONTINUE;
  },
};

const bridgeRunner: PreflightStepRunner<PreflightBridgeInput> = {
  open(ctx) {
    ctx.seat('bridge').patch({ status: 'running', action: '检查浏览器通道' });
  },
  async settle(ctx) {
    const seat = ctx.seat('bridge');
    const bridge: BridgeVerdict = ctx.skipped('bridge')
      ? {
          ok: ctx.previous('bridge')?.status === 'ok',
          detail: ctx.previous('bridge')?.detail ?? '',
          issues: ctx.bridgeIssues(),
        }
      : ctx.withBridge
        ? await ctx.probeBridge()
        : { ok: true, detail: '', issues: [] };
    ctx.facts.bridge = bridge;
    if (bridge.stalled === true) {
      seat.patch({ status: 'failed', detail: bridge.detail, action: undefined });
      return halt('host', bridge.detail, 'host');
    }
    if (ctx.withBridge && ctx.desktopBrowser !== undefined && bridge.ok) {
      await ctx.desktopBrowser.observe().catch(() => undefined);
    }
    const healable = !bridge.ok && ctx.warmReads().length > 0 && canWarm(bridge);
    const drift = bridge.ok ? extensionDriftOf(bridge.facts?.extension, ctx.extension?.version) : undefined;
    const incompatible = bridge.issues.includes('extension-incompatible');
    ctx.facts.extensionIncompatible = incompatible;
    if (!healable) {
      seat.patch({
        status: bridge.ok ? (drift === undefined ? 'ok' : 'warn') : incompatible ? 'failed' : 'warn',
        detail: drift === undefined ? bridge.detail : [bridge.detail, drift].filter((one) => one !== '').join(' · '),
        action: undefined,
        ...(bridge.command === undefined ? {} : { command: bridge.command }),
      });
      return CONTINUE;
    }
    return {
      kind: 'deferred',
      settle: async () => {
        const again = await ctx.probeBridge();
        seat.patch({
          status: again.ok ? 'ok' : 'warn',
          detail: again.detail,
          action: undefined,
          command: again.command,
        });
        ctx.facts.bridge = again;
        return CONTINUE;
      },
    };
  },
};

const diyRunner: PreflightStepRunner<PreflightDiyInput> = {
  openBefore: 'cli',
  open(ctx) {
    if (ctx.probeDiy === undefined) return undefined;
    const started = ctx.probeDiy();
    ctx.seat('diy').patch({ status: 'running' });
    return started;
  },
  settle(ctx, opened) {
    const started = opened as Promise<DiyPresetVerdict | undefined> | undefined;
    if (ctx.skipped('diy') || started === undefined) return CONTINUE;
    return {
      kind: 'deferred',
      settle: async () => {
        const diyGap = await settleDiyStep(
          started,
          ctx.sink,
          ctx.logger,
          ctx.facts.host?.gap?.tier === 'older',
        );
        ctx.facts.diy = diyGap;
        return CONTINUE;
      },
    };
  },
};

const warmRunner: PreflightStepRunner<PreflightWarmInput> = {
  async settle(ctx) {
    if (!ctx.withBridge) return CONTINUE;
    const reads = ctx.warmReads();
    if (reads.length === 0) return CONTINUE;
    const bridge = ctx.facts.bridge ?? { ok: true, detail: '', issues: [] };
    const seat = ctx.seat('warm');
    if (!canWarm(bridge)) {
      seat.patch({ status: 'warn', detail: '' });
      return CONTINUE;
    }
    seat.patch({ status: 'running', action: '预热浏览器站点' });
    const results = await Promise.all(
      reads.map((read) =>
        ctx.exec('warm', opencliCommandLine(ctx.command, read, 'none', ctx.platform), WARM_TIMEOUT_MS, 'safe', WARM_ENV),
      ),
    );
    const failed = reads.filter((_, index) => results[index]?.kind !== 'ok');
    seat.patch({
      status: failed.length === 0 ? 'ok' : 'warn',
      detail: failed.length === 0 ? String(reads.length) : failed.map((read) => read.join(' ')).join(' '),
      action: undefined,
    });
    return CONTINUE;
  },
};

export const PREFLIGHT_STEP_RUNNERS: PreflightStepRunnerMap = {
  toolchain: toolchainRunner,
  runtime: runtimeRunner,
  host: hostRunner,
  cli: cliRunner,
  bridge: bridgeRunner,
  diy: diyRunner,
  warm: warmRunner,
};

export function preflightEarlyStartsOf(anchor: PreflightStepId): readonly PreflightStepId[] {
  return (Object.keys(PREFLIGHT_STEP_RUNNERS) as PreflightStepId[]).filter(
    (id) => PREFLIGHT_STEP_RUNNERS[id].openBefore === anchor,
  );
}