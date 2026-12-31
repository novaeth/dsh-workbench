
import { messageOf } from '@dsh-workbench/shared/host-internal/base';
import type { RuntimeCapabilities } from '@dsh-workbench/shared';
import { type BrowserExtension } from '@dsh-workbench/shared/host-internal/adapters';
import {
  PREFLIGHT_DOCTOR_TIMEOUT_MS,
  PREFLIGHT_FRESH_MS,
  PREFLIGHT_INSTALL_TIMEOUT_MS,
  PREFLIGHT_VERSION_TIMEOUT_MS,
} from '@dsh-workbench/shared/host-internal/base';
import { hostOsOf, quoteShellArgFor, tailLines } from '@dsh-workbench/shared/host-internal/platform';
import { now } from '@dsh-workbench/shared/host-internal/runtime';
import { productWrite, type Seam } from '@dsh-workbench/shared/host-internal/seam';
import { createBridgeProbe, type BridgeVerdict } from './preflight-bridge.js';
import type { PreflightBridgeIssue } from '../runtime/bridge-report.js';
import type { SettledHost } from './preflight-steps.js';
import { extensionResolverOf } from './preflight-extension.js';
import { notePreflightFailed, notePreflightHold } from './preflight-note.js';
import { persistPreflightSnapshot } from './preflight-snapshot.js';
import type { DiyPresetVerdict } from './diy-preset-health.js';
import {
  PREFLIGHT_STEP_RUNNERS,
  preflightEarlyStartsOf,
  type PreflightRunnerCore,
  type PreflightRunFacts,
  type PreflightStepInputs,
  type PreflightStepOutcome,
  type PreflightStepSeat,
  type PreflightStepTurn,
} from './preflight-step-runners.js';
import { patchPreflightStep, preflightSkipOf, preflightStepsOf, preflightStepOrder, type PreflightStepPresence } from './preflight-step-registry.js';
import { opencliInstallCommand } from '../install/install.js';
import type { LocalNpmProvision } from '../toolchain/toolchain.js';
import type { ToolchainReport } from '../toolchain/toolchain-probe.js';
import type { DesktopBrowser } from '../runtime/browser-wake.js';
import { bridgeFixCommand } from '../runtime/browser-wake.js';
import { probeOpencliVersion, type OpencliVersionRun, type OpencliVersionVerdict } from '../self-update/version/version-probe.js';
import { createProbeInstanceState, type ProbeInstanceState } from '../probe/probe-instance.js';

export { classifyFailure, type PreflightFailure } from './preflight-failure.js';

export type PreflightGuidance = 'install' | 'path' | 'shell' | 'host' | 'retry';

export type PreflightStepStatus = 'pending' | 'running' | 'ok' | 'warn' | 'failed';

import type {
  PreflightHostStanding,
  PreflightPaths,
  PreflightSnapshot,
  PreflightStep,
  PreflightStepId,
} from '@dsh-workbench/shared/host-internal/supply';
export { readBridgeReport } from '../runtime/bridge-report.js';
export type { PreflightBridgeIssue } from '../runtime/bridge-report.js';
export type {
  PreflightDiyGap,
  PreflightHostGap,
  PreflightHostStanding,
  PreflightSnapshot,
  PreflightStep,
  PreflightStepId,
} from '@dsh-workbench/shared/host-internal/supply';

export interface Preflight {
  run(options?: { hard?: boolean; only?: PreflightStepId }): Promise<PreflightSnapshot>;
  snapshot(): PreflightSnapshot;
}

function openStepOf<K extends PreflightStepId>(
  id: K,
  inputs: PreflightStepInputs,
  opened: Map<PreflightStepId, unknown>,
): void {
  const runner = PREFLIGHT_STEP_RUNNERS[id];
  if (runner.open !== undefined) opened.set(id, runner.open(inputs[id]));
}

async function settleStepOf<K extends PreflightStepId>(
  id: K,
  inputs: PreflightStepInputs,
  opened: unknown,
): Promise<PreflightStepTurn> {
  return await PREFLIGHT_STEP_RUNNERS[id].settle(inputs[id], opened);
}

export function opencliInstallCommandDefault(): string {
  return opencliInstallCommand();
}

export { canWarm, type BridgeVerdict } from './preflight-bridge.js';

export function createPreflight(options: {
  seam: Seam;
  command?: string;
  installCommand?: string;
  logger?: { warn?(message: string): void } | undefined;
  install?: (() => Promise<{ ok: boolean; detail: string }>) | undefined;
  installed?: (() => boolean) | undefined;
  installedNote?: (() => string | undefined) | undefined;
  installedProblem?: (() => string | undefined) | undefined;
  versionAttempts?: number | undefined;
  withToolchainLock?: (<T>(run: () => Promise<T>) => Promise<T>) | undefined;
  warmReads?: (() => readonly (readonly string[])[]) | undefined;
  probeDiy?: (() => Promise<DiyPresetVerdict | undefined>) | undefined;
  probeHost?: (() => PreflightHostStanding | undefined) | undefined;
  probeToolchain?: (() => Promise<ToolchainReport>) | undefined;
  provisionNpm?: (() => Promise<LocalNpmProvision>) | undefined;
  desktopBrowser?: DesktopBrowser | undefined;
  extension?: (() => BrowserExtension | undefined) | undefined;
  extensionDir?: string | undefined;
  capabilities?: RuntimeCapabilities | undefined;
  runtimeCheck?: (() => Promise<{ ok: boolean; detail: string }>) | undefined;
  runtimeLabel?: string | undefined;
  platform?: NodeJS.Platform | undefined;
  diag?: import('@dsh-workbench/shared/host-internal/runtime').DiagRecorder | undefined;
  snapshotRoot?: string | undefined;
  paths?: PreflightPaths | undefined;
  probe?: ProbeInstanceState | undefined;
}): Preflight {
  const { seam, command = 'opencli', logger } = options;
  const probe = options.probe ?? createProbeInstanceState();
  const platform = options.platform;
  const targetOs = hostOsOf(platform);
  const commandToken = quoteShellArgFor(command, targetOs);
  const capabilities = options.capabilities ?? { console: true, pluginMarket: true, browserBridge: true };
  const withConsole = capabilities.console;
  const withBridge = capabilities.browserBridge;
  const installCommand = options.installCommand ?? opencliInstallCommandDefault();
  const warmReads = (): readonly (readonly string[])[] => options.warmReads?.() ?? [];
  const stepPresence = (): PreflightStepPresence => ({
    toolchain: options.probeToolchain !== undefined,
    runtime: options.runtimeCheck !== undefined,
    ...(options.runtimeLabel === undefined ? {} : { runtimeLabel: options.runtimeLabel }),
    host: options.probeHost !== undefined,
    cli: withConsole,
    bridge: withBridge,
    diy: options.probeDiy !== undefined,
    warm: warmReads().length > 0,
  });
  const steps = (): PreflightStep[] => preflightStepsOf(stepPresence());
  let logLines: string[] = [];
  const stepLogs = new Map<PreflightStepId, string[]>();

  function appendLog(stepId: PreflightStepId, text: string): void {
    const stepLines = stepLogs.get(stepId) ?? [];
    for (const line of String(text).split('\n')) {
      if (line.trim() === '') continue;
      const clipped = line.length > 400 ? `${line.slice(0, 400)}…` : line;
      stepLines.push(clipped);
      logLines.push(clipped);
    }
    if (stepLines.length > 200) stepLines.splice(0, stepLines.length - 200);
    if (logLines.length > 200) logLines = logLines.slice(-200);
    stepLogs.set(stepId, stepLines);
    set({
      steps: patchPreflightStep(current.steps, stepId, { log: [...stepLines] }),
    });
  }
  let current: PreflightSnapshot = {
    phase: 'idle',
    steps: steps(),
    at: now(),
    log: [],
    ...(options.paths === undefined ? {} : { paths: options.paths }),
    ...(options.desktopBrowser === undefined ? {} : { canWakeBrowser: true }),
    ...(options.extensionDir === undefined ? {} : { extensionDir: options.extensionDir }),
  };
  let running: Promise<PreflightSnapshot> | null = null;
  let shellStalled = false;

  function set(next: Partial<PreflightSnapshot> & { steps?: PreflightStep[] }): PreflightSnapshot {
    if (next.phase === 'failed') {
      const stage = (next.steps ?? current.steps).find((item) => item.status === 'failed')?.id;
      notePreflightFailed(options.diag, next.failure ?? 'unknown', next.error ?? '', stage);
    }
    current = { ...current, ...next, log: [...logLines], at: now() };
    if (options.snapshotRoot !== undefined) persistPreflightSnapshot(options.snapshotRoot, current);
    return current;
  }

  const patchStep = (id: PreflightStepId, patch: Partial<PreflightStep>): PreflightSnapshot =>
    set({ steps: patchPreflightStep(current.steps, id, patch) });

  async function exec(
    stepId: PreflightStepId,
    commandLine: string,
    timeoutMs: number,
    retry: 'safe' | 'never' = 'safe',
    env?: Readonly<Record<string, string>>,
  ): Promise<
    | { kind: 'ok'; stdout: string }
    | { kind: 'nonzero'; detail: string }
    | { kind: 'error'; detail: string }
    | { kind: 'stalled'; detail: string }
  > {
    if (shellStalled) {
      return { kind: 'stalled', detail: `前一条命令就没交回结果，这一步没跑：${commandLine}` };
    }
    appendLog(stepId, `> ${commandLine}`);
    try {
      const result = await seam.run({
        command: commandLine,
        intent: productWrite(),
        timeoutMs,
        retry,
        ...(env === undefined ? {} : { env }),
      });
      if (result.stalled) {
        shellStalled = true;
        appendLog(stepId, `没返回：${commandLine}`);
        return { kind: 'stalled', detail: `没有返回（宿主没把结果交回来）：${commandLine}` };
      }
      if (result.timedOut) {
        appendLog(stepId, `超时（${String(timeoutMs)} ms）：${commandLine}`);
        return { kind: 'error', detail: `超时（${String(timeoutMs)} ms）：${commandLine}` };
      }
      const output = result.stdout || result.stderr;
      if (output.trim() !== '') appendLog(stepId, tailLines(output, 12));
      if (result.exitCode !== 0) {
        return { kind: 'nonzero', detail: tailLines(result.stderr || result.stdout, 4) };
      }
      return { kind: 'ok', stdout: result.stdout };
    } catch (error) {
      appendLog(stepId, String(error));
      return { kind: 'error', detail: String(error) };
    }
  }

  async function probeVersionOnce(): Promise<OpencliVersionRun> {
    const run = () => exec('cli', `${commandToken} --version`, PREFLIGHT_VERSION_TIMEOUT_MS);
    if (options.withToolchainLock === undefined) return run();
    try {
      return await options.withToolchainLock(run);
    } catch (error) {
      return { kind: 'error', detail: `等隔离运行时准备好时出错：${String(error)}` };
    }
  }

  async function probeVersion(): Promise<OpencliVersionVerdict> {
    return probeOpencliVersion({
      run: probeVersionOnce,
      attempts: options.versionAttempts ?? 1,
      installed: options.installed,
      log: (line) => appendLog('cli', line),
    });
  }

  const probeBridge = createBridgeProbe({
    doctor: () => exec('bridge', `${commandToken} doctor`, PREFLIGHT_DOCTOR_TIMEOUT_MS),
    stop: () => exec('bridge', `${commandToken} daemon stop`, PREFLIGHT_DOCTOR_TIMEOUT_MS, 'never'),
    restart: () => exec('bridge', `${commandToken} daemon restart`, PREFLIGHT_DOCTOR_TIMEOUT_MS, 'never'),
    log: (line) => appendLog('bridge', line),
    fixCommand: (issues) => bridgeFixCommand(command, issues, platform),
    instance: probe,
  });

  async function installOpencli(): Promise<{ ok: boolean; detail: string }> {
    if (options.install !== undefined) {
      appendLog('cli', '> 安装 opencli');
      const installed = await options.install();
      if (installed.detail.trim() !== '') appendLog('cli', installed.detail);
      return installed;
    }
    const result = await exec('cli', installCommand, PREFLIGHT_INSTALL_TIMEOUT_MS, 'never');
    if (result.kind !== 'ok') return { ok: false, detail: result.detail };
    return { ok: true, detail: tailLines(result.stdout, 1) };
  }

const stepSink = {
    get steps() {
      return current.steps;
    },
    patch: (id: PreflightStepId, patch: Partial<PreflightStep>) => {
      patchStep(id, patch);
    },
    drop: (id: PreflightStepId) => {
      set({ steps: current.steps.filter((item) => item.id !== id) });
    },
  };

  function seatOf(id: PreflightStepId): PreflightStepSeat {
    return {
      patch: (patch) => {
        patchStep(id, patch);
      },
      drop: () => {
        set({ steps: current.steps.filter((item) => item.id !== id) });
      },
      log: (text) => {
        appendLog(id, text);
      },
    };
  }

  async function doRun(from?: PreflightStepId): Promise<PreflightSnapshot> {
    const extension = extensionResolverOf({
      extension: options.extension,
      extensionDir: options.extensionDir,
      ...(logger === undefined ? {} : { log: (message: string) => logger.warn?.(message) }),
    })();
    const skip = preflightSkipOf(from);
    const previous = new Map(current.steps.map((item) => [item.id, item]));
    shellStalled = false;
    logLines = [];
    stepLogs.clear();
    set({
      phase: 'checking',
      error: undefined,
      failure: undefined,
      guidance: undefined,
      bridgeIssues: undefined,
      hostGap: undefined,
      hostFacts: undefined,
      diyGap: undefined,
      steps: steps().map((item) => {
        const kept = skip(item.id) ? previous.get(item.id) : undefined;
        return kept ?? item;
      }),
    });

    const facts: PreflightRunFacts = {};
    const core: PreflightRunnerCore = {
      facts,
      sink: stepSink,
      skipped: skip,
      setPhase: (phase) => {
        set({ phase });
      },
      seat: seatOf,
    };
    const inputs: PreflightStepInputs = {
      toolchain: { ...core, probeToolchain: options.probeToolchain },
      runtime: { ...core, runtimeCheck: options.runtimeCheck },
      host: { ...core, probeHost: options.probeHost },
      cli: {
        ...core,
        withConsole,
        installCommand,
        installed: options.installed,
        installedNote: options.installedNote,
        installedProblem: options.installedProblem,
        probeVersion,
        installOpencli,
      },
      bridge: {
        ...core,
        withBridge,
        extension,
        desktopBrowser: options.desktopBrowser,
        previous: (id) => previous.get(id),
        bridgeIssues: () => (current.bridgeIssues ?? []) as readonly PreflightBridgeIssue[],
        probeBridge,
        warmReads,
      },
      diy: { ...core, probeDiy: options.probeDiy, logger },
      warm: { ...core, withBridge, command, platform, warmReads, exec },
    };

    const fail = (outcome: Extract<PreflightStepOutcome, { kind: 'halt' }>): PreflightSnapshot =>
      set({ phase: 'failed', error: outcome.error, failure: outcome.failure, guidance: outcome.guidance });
    const opened = new Map<PreflightStepId, unknown>();
    const deferred: Array<() => Promise<PreflightStepOutcome>> = [];
    for (const id of preflightStepOrder()) {
      for (const early of preflightEarlyStartsOf(id)) {
        if (!skip(early) && !opened.has(early)) openStepOf(early, inputs, opened);
      }
      if (!skip(id) && !opened.has(id)) openStepOf(id, inputs, opened);
      const turn = await settleStepOf(id, inputs, opened.get(id));
      if (turn.kind === 'halt') return fail(turn);
      if (turn.kind === 'deferred') deferred.push(turn.settle);
    }
    for (const settle of deferred) {
      const outcome = await settle();
      if (outcome.kind === 'halt') return fail(outcome);
    }

    const bridge: BridgeVerdict = facts.bridge ?? { ok: true, detail: '', issues: [] };
    const host: SettledHost = facts.host ?? {};
    logger?.warn?.(
      `[dsh-workbench] 环境体检：${current.steps.map((item) => `${item.id}=${item.status}`).join(' ')}`,
    );
    const extensionTarget = facts.extensionIncompatible === true ? extension?.version : undefined;
    const ready = set({
      phase: 'ready',
      ...(bridge.ok ? {} : { bridgeIssues: bridge.issues }),
      ...(extensionTarget === undefined ? {} : { extensionTarget }),
      ...(extension === undefined ? {} : { extensionDir: extension.dir }),
      ...(host.gap === undefined ? {} : { hostGap: host.gap }),
      ...(host.facts === undefined ? {} : { hostFacts: host.facts }),
      ...(facts.diy === undefined ? {} : { diyGap: facts.diy }),
    });
    notePreflightHold(options.diag, ready);
    return ready;
  }

  function freshReady(): boolean {
    return current.phase === 'ready' && now() - current.at < PREFLIGHT_FRESH_MS;
  }

  async function start(runOptions: { hard?: boolean; only?: PreflightStepId } = {}): Promise<PreflightSnapshot> {
    if (running !== null) return running;
    if (runOptions.hard !== true && runOptions.only === undefined && freshReady()) return current;

    const inflight = doRun(runOptions.only).catch((error: unknown) =>
      set({
        phase: 'failed',
        error: messageOf(error),
        failure: 'unknown',
        guidance: 'install',
      }),
    );
    running = inflight;
    await inflight;
    running = null;
    return inflight;
  }

  return {
    run: start,
    snapshot() {
      return current;
    },
  };
}
