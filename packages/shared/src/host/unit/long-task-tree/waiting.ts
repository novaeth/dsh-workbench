import type { PresentationIntervention } from '../../../contract/long-task/presentation.js';
import { interventionHasBody } from '../../../contract/long-task/presentation.js';
import type {
  HumanWaitOptions,
  HumanWaitPort,
  HumanWaitProbeResult,
  HumanWaitResult,
} from '../../../contract/long-task/wait.js';
import { HumanWaitTimeoutError, HumanWaitUnavailableError } from '../../../contract/long-task/wait.js';
import type { LongTaskNeedHandlers, LongTaskStageWait } from '../../../contract/long-task/tree.js';
import { epochOf } from '../../runtime/time.js';
import {
  abortError,
  findNode,
  isTerminal,
  type TreeHost,
  type TreeNode,
  type TreeRun,
  type WaitDeferred,
  type WaitResolvedOptions,
  type WaitRuntime,
  type WaitState,
} from './types.js';

const EVERY_MS_DEFAULT = 3000;
const EVERY_MS_MIN = 250;
const EVERY_MS_MAX = 60000;
const CHECK_TIMEOUT_DEFAULT = 10000;
const CHECK_TIMEOUT_MIN = 1000;
const CHECK_TIMEOUT_MAX = 60000;
const ERRORS_BEFORE_MANUAL_DEFAULT = 5;

type CheckOutcome = 'ok' | 'no' | 'error' | 'timeout' | 'aborted';
type ProbeOutcome = CheckOutcome | 'stale';
type DegradeReason = 'errors' | 'deadline' | 'idle';

function clampOf(value: number | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

function everyOf(everyMs: HumanWaitOptions['everyMs']): number | ((n: number) => number) {
  if (typeof everyMs === 'function') return everyMs;
  return clampOf(everyMs, EVERY_MS_DEFAULT, EVERY_MS_MIN, EVERY_MS_MAX);
}

function intervalOf(everyMs: number | ((n: number) => number), n: number): number {
  const raw = typeof everyMs === 'function' ? everyMs(n) : everyMs * 2 ** (n - 1);
  if (Number.isFinite(raw)) return Math.min(EVERY_MS_MAX, Math.max(EVERY_MS_MIN, Math.trunc(raw)));
  return raw === Number.POSITIVE_INFINITY ? EVERY_MS_MAX : EVERY_MS_DEFAULT;
}

function resolvedOptionsOf(options: HumanWaitOptions): WaitResolvedOptions {
  return {
    check: options.check,
    everyMs: everyOf(options.everyMs),
    checkTimeoutMs: clampOf(options.checkTimeoutMs, CHECK_TIMEOUT_DEFAULT, CHECK_TIMEOUT_MIN, CHECK_TIMEOUT_MAX),
    maxMs: clampOf(options.maxMs, 0, 0, Number.MAX_SAFE_INTEGER),
    onTimeout: options.onTimeout ?? 'manual',
    errorsBeforeManual: clampOf(options.errorsBeforeManual, ERRORS_BEFORE_MANUAL_DEFAULT, 1, Number.MAX_SAFE_INTEGER),
    idleStopMs: clampOf(options.idleStopMs, 0, 0, Number.MAX_SAFE_INTEGER),
    answer: options.answer,
  };
}

function modeOf(intervention: PresentationIntervention, options: WaitResolvedOptions): 'auto' | 'manual' {
  const hasFields = (intervention.fields ?? []).length > 0;
  return options.check !== undefined && !hasFields ? 'auto' : 'manual';
}

function waitStateOf(intervention: PresentationIntervention, options: WaitResolvedOptions, at: string): WaitState {
  return {
    mode: modeOf(intervention, options),
    timedOut: false,
    checking: false,
    checks: 0,
    since: at,
    idleSince: at,
    timeoutMs: options.checkTimeoutMs,
  };
}

export function portOf<S>(host: TreeHost<S>, run: TreeRun<S>, path: string): HumanWaitPort {
  const port: HumanWaitPort = {
    wait: (intervention, options) => waitOn(host, run, path, port, intervention, options),
    bind: (stepId) => portOf(host, run, path + '.' + stepId),
  };
  return port;
}

export async function waitOn<S>(
  host: TreeHost<S>,
  run: TreeRun<S>,
  path: string,
  port: HumanWaitPort,
  intervention: PresentationIntervention,
  options: HumanWaitOptions,
): Promise<HumanWaitResult> {
  const node = assertWaitable(run, path);
  if (!interventionHasBody(intervention)) {
    throw new Error('要人处理时至少要给 hint、actions、fields 之一，否则人没法处理');
  }
  const resolved = resolvedOptionsOf(options);
  const check = resolved.check;
  let errors = 0;
  if (check !== undefined && modeOf(intervention, resolved) === 'auto') {
    const precheck = await checkOf(host, check, new AbortController(), run.controller.signal, resolved.checkTimeoutMs);
    if (precheck === 'aborted') throw abortError();
    if (precheck === 'ok') return { resumed: 'probe' };
    if (precheck !== 'no') errors = 1;
  }
  return new Promise<HumanWaitResult>((resolve, reject) => {
    const generation = (node.waitSeq ?? 0) + 1;
    const deferred: WaitDeferred = { resolve, reject, generation };
    enterWait(host, run, path, port, intervention, resolved, deferred, errors);
  });
}

function enterWait<S>(
  host: TreeHost<S>,
  run: TreeRun<S>,
  path: string,
  port: HumanWaitPort,
  intervention: PresentationIntervention,
  options: WaitResolvedOptions,
  deferred: WaitDeferred,
  errors = 0,
): void {
  const node = assertWaitable(run, path);
  const at = host.now();
  const state = waitStateOf(intervention, options, at);
  const runtime: WaitRuntime = { port, options, deferred, errors, serial: 0 };
  node.wait = state;
  node.waitRuntime = runtime;
  node.waitSeq = deferred.generation;
  node.own = 'waiting';
  node.intervention = intervention;
  node.handlers = handlersOf(host, run, node, deferred.generation, options);
  if (node.startedAt === undefined) node.startedAt = at;
  if (state.mode === 'auto') {
    run.waitStats.autoEntries += 1;
    startLoop(host, run, node, runtime);
  }
  host.changed(run, node);
}

export function finishWait<S>(
  host: TreeHost<S>,
  run: TreeRun<S>,
  node: TreeNode,
  generation: number,
  outcome: HumanWaitResult | Error,
): void {
  const runtime = node.waitRuntime;
  if (node.wait === undefined || runtime === undefined || runtime.deferred.generation !== generation) return;
  countOutcome(run, outcome);
  discardRuntime(runtime);
  node.wait = undefined;
  node.waitRuntime = undefined;
  node.intervention = undefined;
  node.handlers = undefined;
  node.own = 'running';
  if (outcome instanceof Error) runtime.deferred.reject(outcome);
  else runtime.deferred.resolve(outcome);
  host.changed(run, node);
}

export function clearWait(node: TreeNode): void {
  const runtime = node.waitRuntime;
  if (node.wait === undefined && runtime === undefined) return;
  node.wait = undefined;
  node.waitRuntime = undefined;
  node.intervention = undefined;
  node.handlers = undefined;
  if (runtime === undefined) return;
  discardRuntime(runtime);
  runtime.deferred.reject(abortError());
}

export function clearWaits(nodes: readonly TreeNode[]): void {
  for (const node of nodes) {
    clearWait(node);
    clearWaits(node.children);
  }
}

export function activeWait(node: TreeNode): boolean {
  return node.wait !== undefined && node.own === 'waiting';
}

export function waitOf(node: TreeNode): LongTaskStageWait | undefined {
  return node.wait === undefined ? undefined : { ...node.wait };
}

export function probeWait<S>(
  host: TreeHost<S>,
  run: TreeRun<S>,
  node: TreeNode,
): HumanWaitProbeResult | Promise<HumanWaitProbeResult> {
  const state = node.wait;
  const runtime = node.waitRuntime;
  if (state === undefined || runtime === undefined || !activeWait(node)) return 'unknown';
  if (runtime.inflight !== undefined) return 'checking';
  if (runtime.options.check === undefined) return 'unavailable';
  return manualProbe(host, run, node, runtime);
}

async function manualProbe<S>(
  host: TreeHost<S>,
  run: TreeRun<S>,
  node: TreeNode,
  runtime: WaitRuntime,
): Promise<HumanWaitProbeResult> {
  const state = node.wait;
  if (state === undefined) return 'unknown';
  state.checking = true;
  state.idleSince = host.now();
  run.waitStats.rechecks += 1;
  host.changed(run, node);
  const outcome = await probeOnce(host, run, node, runtime, false);
  if (outcome === 'ok') return node.wait === undefined ? 'resumed' : 'ready';
  if (outcome === 'no' || outcome === 'error' || outcome === 'timeout') return outcome;
  return 'unknown';
}

async function probeOnce<S>(
  host: TreeHost<S>,
  run: TreeRun<S>,
  node: TreeNode,
  runtime: WaitRuntime,
  auto: boolean,
): Promise<ProbeOutcome> {
  const state = node.wait;
  const check = runtime.options.check;
  if (state === undefined || check === undefined || runtime.inflight !== undefined) return 'stale';
  runtime.serial += 1;
  const generation = runtime.serial;
  const controller = new AbortController();
  runtime.inflight = { controller, generation };
  state.checking = true;
  if (auto) {
    state.checks += 1;
    run.waitStats.probes += 1;
  }
  const outcome = await checkOf(host, check, controller, run.controller.signal, timeoutOf(host, runtime, state));
  if (runtime.inflight?.generation !== generation) return 'stale';
  runtime.inflight = undefined;
  const live = node.wait;
  if (live === undefined || node.waitRuntime !== runtime) return 'stale';
  live.checking = false;
  if (outcome === 'aborted') return 'aborted';
  if (outcome === 'timeout' && auto && expireOf(host, run, node, runtime, live)) return 'timeout';
  live.lastCheckAt = host.now();
  live.lastCheckResult = outcome === 'ok' ? 'ok' : outcome === 'no' ? 'no' : 'error';
  runtime.errors = outcome === 'ok' || outcome === 'no' ? 0 : runtime.errors + 1;
  if (outcome === 'ok') {
    if (live.mode === 'auto') finishWait(host, run, node, runtime.deferred.generation, { resumed: 'probe' });
    else if (!auto) host.changed(run, node);
    return 'ok';
  }
  if (auto) {
    if (outcome !== 'no' && runtime.errors >= runtime.options.errorsBeforeManual) {
      degradeWait(host, run, node, 'errors');
    }
    return outcome;
  }
  host.changed(run, node);
  return outcome;
}

function checkOf<S>(
  host: TreeHost<S>,
  check: (signal: AbortSignal) => boolean | Promise<boolean>,
  probe: AbortController,
  stop: AbortSignal,
  timeoutMs: number,
): Promise<CheckOutcome> {
  const expiry = new AbortController();
  return new Promise<CheckOutcome>((resolve) => {
    let settled = false;
    const settle = (outcome: CheckOutcome): void => {
      if (settled) return;
      settled = true;
      stop.removeEventListener('abort', onStop);
      probe.signal.removeEventListener('abort', onStop);
      expiry.abort();
      resolve(outcome);
    };
    const onStop = (): void => {
      settle('aborted');
      probe.abort();
    };
    if (stop.aborted || probe.signal.aborted) {
      settle('aborted');
      return;
    }
    stop.addEventListener('abort', onStop, { once: true });
    probe.signal.addEventListener('abort', onStop, { once: true });
    void Promise.resolve()
      .then(() => check(probe.signal))
      .then(
        (value) => settle(value ? 'ok' : 'no'),
        () => settle('error'),
      );
    void Promise.resolve()
      .then(() => host.sleep(timeoutMs, expiry.signal))
      .then(
        () => {
          if (settled) return;
          settle('timeout');
          probe.abort();
        },
        () => undefined,
      );
  });
}

function assertWaitable<S>(run: TreeRun<S>, path: string): TreeNode {
  if (run.controller.signal.aborted) throw abortError();
  if (run.stopping) throw abortError();
  if (run.settled) throw new HumanWaitUnavailableError('unknown-step');
  const node = findNode(run.stages, path);
  if (node === undefined) throw new HumanWaitUnavailableError('unknown-step');
  if (isTerminal(node.own)) throw new HumanWaitUnavailableError('unknown-step');
  if (activeWait(node)) throw new HumanWaitUnavailableError('unknown-step');
  if (node.own === 'pending') throw new HumanWaitUnavailableError('unknown-step');
  return node;
}

function handlersOf<S>(
  host: TreeHost<S>,
  run: TreeRun<S>,
  node: TreeNode,
  generation: number,
  options: WaitResolvedOptions,
): LongTaskNeedHandlers {
  return {
    recheck: () => {
      void probeWait(host, run, node);
    },
    confirm: () => {
      finishWait(host, run, node, generation, { resumed: 'user' });
    },
    ...(options.answer === undefined
      ? {}
      : {
          answer: (values: Readonly<Record<string, string>>) => {
            finishWait(host, run, node, generation, { resumed: 'answer', values });
            options.answer?.(values);
          },
        }),
  };
}

function startLoop<S>(host: TreeHost<S>, run: TreeRun<S>, node: TreeNode, runtime: WaitRuntime): void {
  const loop = new AbortController();
  runtime.loop = loop;
  void pump(host, run, node, runtime, loop);
}

async function pump<S>(
  host: TreeHost<S>,
  run: TreeRun<S>,
  node: TreeNode,
  runtime: WaitRuntime,
  loop: AbortController,
): Promise<void> {
  while (!loop.signal.aborted) {
    const state = node.wait;
    if (state === undefined || state.mode !== 'auto' || node.waitRuntime !== runtime) return;
    const frame = frameOf(host, runtime, state);
    const slept = await sleepFrame(host, frame, loop.signal);
    if (!slept || loop.signal.aborted) return;
    const live = node.wait;
    if (live === undefined || live.mode !== 'auto' || node.waitRuntime !== runtime) return;
    if (expireOf(host, run, node, runtime, live)) return;
    if (runtime.inflight !== undefined) continue;
    const outcome = await probeOnce(host, run, node, runtime, true);
    if (outcome === 'stale' || outcome === 'aborted') return;
    const after = node.wait;
    if (after === undefined || after.mode !== 'auto' || node.waitRuntime !== runtime) return;
  }
}

function frameOf<S>(host: TreeHost<S>, runtime: WaitRuntime, state: WaitState): number {
  return limitOf(host, runtime, state, intervalOf(runtime.options.everyMs, state.checks + 1));
}

function timeoutOf<S>(host: TreeHost<S>, runtime: WaitRuntime, state: WaitState): number {
  return limitOf(host, runtime, state, runtime.options.checkTimeoutMs);
}

function limitOf<S>(host: TreeHost<S>, runtime: WaitRuntime, state: WaitState, base: number): number {
  if (state.mode !== 'auto') return Math.max(0, Math.trunc(base));
  const at = host.clock();
  let limit = base;
  if (runtime.options.maxMs > 0) {
    limit = Math.min(limit, Math.max(0, epochOf(state.since) + runtime.options.maxMs - at));
  }
  if (runtime.options.idleStopMs > 0) {
    limit = Math.min(limit, Math.max(0, epochOf(state.idleSince) + runtime.options.idleStopMs - at));
  }
  return Math.max(0, Math.trunc(limit));
}

function expireOf<S>(
  host: TreeHost<S>,
  run: TreeRun<S>,
  node: TreeNode,
  runtime: WaitRuntime,
  state: WaitState,
): boolean {
  const at = host.clock();
  if (runtime.options.maxMs > 0 && at - epochOf(state.since) >= runtime.options.maxMs) {
    degradeWait(host, run, node, 'deadline');
    return true;
  }
  if (runtime.options.idleStopMs > 0 && at - epochOf(state.idleSince) >= runtime.options.idleStopMs) {
    degradeWait(host, run, node, 'idle');
    return true;
  }
  return false;
}

function degradeWait<S>(host: TreeHost<S>, run: TreeRun<S>, node: TreeNode, reason: DegradeReason): void {
  const runtime = node.waitRuntime;
  const state = node.wait;
  if (runtime === undefined || state === undefined) return;
  if (reason === 'deadline' && runtime.options.onTimeout !== 'manual') {
    const outcome = runtime.options.onTimeout === 'fail' ? new HumanWaitTimeoutError() : { expired: true as const };
    finishWait(host, run, node, runtime.deferred.generation, outcome);
    return;
  }
  discardRuntime(runtime);
  state.mode = 'manual';
  state.checking = false;
  state.degradeReason = reason;
  if (reason === 'deadline') {
    state.timedOut = true;
    run.waitStats.deadlineDegrades += 1;
  } else if (reason === 'idle') {
    run.waitStats.idleDegrades += 1;
  } else {
    run.waitStats.errorDegrades += 1;
  }
  host.changed(run, node);
}

function sleepFrame<S>(host: TreeHost<S>, ms: number, signal: AbortSignal): Promise<boolean> {
  return Promise.resolve()
    .then(() => host.sleep(ms, signal))
    .then(
      () => true,
      () => false,
    );
}

function discardRuntime(runtime: WaitRuntime): void {
  runtime.loop?.abort();
  runtime.loop = undefined;
  runtime.inflight?.controller.abort();
  runtime.inflight = undefined;
}

function countOutcome<S>(run: TreeRun<S>, outcome: HumanWaitResult | Error): void {
  if (outcome instanceof Error || 'expired' in outcome) return;
  if (outcome.resumed === 'probe') run.waitStats.probeResumes += 1;
  else if (outcome.resumed === 'user') run.waitStats.userResumes += 1;
  else run.waitStats.answerResumes += 1;
}