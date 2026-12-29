import type {
  ActivityEntry,
  ActivityFailureCode,
  ActivityKind,
  ActivityOutcome,
  ActivityStatus,
  LandingKind,
  MarketActionVerb,
  ReadEntry,
  ReadReason,
  RestartRequired,
} from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { WorkbenchSelfUpdate } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { CapabilityRow, InstalledModule, WorkbenchState, World } from '@dsh-workbench/testkit';
import {
  isMarketActionVerb,
  provisionActionSpecOf,
  provisionJournalTargetOf,
  provisionTargetOf,
  splitNpmSpec,
  targetBodyOfKind,
  targetKindOf,
} from '@dsh-workbench/shared/host-internal';
import type { ProvisionAction } from '@dsh-workbench/shared/host-internal';

export interface FlowRead {
  readonly purpose: 'landing' | 'global' | 'verification';
  readonly status: 'running' | 'failed' | 'completed';
  readonly reason?: ReadReason;
  readonly outcome?: 'landed' | 'not-landed' | 'confirmed' | 'not-installed' | 'unchecked' | 'concluded';
}

export interface FlowWorld {
  readonly kind: 'install' | 'update' | 'remove' | 'needs' | 'plugin';
  readonly unit?: string;
  readonly pkg?: string;
  readonly version?: string;
}

export interface FlowResponse {
  readonly application: 'applied' | 'restart-required' | 'failed' | 'cancelled';
  readonly unit?: string;
  readonly pkg?: string;
  readonly version?: string;
  readonly errorCode?: string;
  readonly errorDetail?: string;
}

export interface FlowPhase {
  readonly at: number;
  readonly status?: ActivityStatus;
  readonly failure?: string;
  readonly failureCode?: ActivityFailureCode;
  readonly restored?: string;
  readonly outcome?: ActivityOutcome;
  readonly reason?: ReadReason;
  readonly result?: 'installed' | 'removed';
  readonly version?: string;
  readonly reads?: readonly FlowRead[];
  readonly restart?: { readonly target: string; readonly kind: RestartRequired['kind']; readonly version?: string } | null;
  readonly world?: FlowWorld;
  readonly workbench?: Partial<WorkbenchState>;
  readonly selfUpdate?: WorkbenchSelfUpdate;
  readonly respond?: FlowResponse;
  readonly onCancel?: boolean;
}

export interface LiveFlow {
  readonly target: string;
  readonly kind: ActivityKind;
  readonly landing: LandingKind;
  readonly label?: string;
  readonly verb?: MarketActionVerb;
  readonly origin?: string;
  readonly phases: readonly FlowPhase[];
}

export interface FlowReadState extends FlowRead {
  readonly readId: string;
  readonly startedAt: number;
  readonly concludedAt?: number;
}

export interface LiveRun {
  readonly requestId: string;
  readonly action: string;
  readonly flow: LiveFlow;
  readonly startedAt: number;
  status: ActivityStatus;
  verb?: MarketActionVerb;
  origin?: string;
  failure?: string;
  failureCode?: ActivityFailureCode;
  restored?: string;
  outcome?: ActivityOutcome;
  reason?: string;
  result?: 'installed' | 'removed';
  version?: string;
  restart?: RestartRequired;
  reads: FlowReadState[];
  finishedAt?: number;
}

export interface LiveAction {
  readonly requestId: string;
  readonly action: string;
  readonly target: string;
  readonly kind: ActivityKind;
  readonly landing: LandingKind;
  readonly unit?: string;
  readonly name?: string;
  readonly version?: string;
  readonly verb?: MarketActionVerb;
  readonly origin?: string;
  readonly startedAt: number;
  readonly ms: number;
}

export interface LiveDone extends LiveAction {
  readonly result: 'installed' | 'removed';
  readonly status: 'succeeded' | 'failed' | 'awaiting-landing';
  readonly application: 'applied' | 'restart-required' | 'failed' | 'cancelled';
  readonly failure?: string;
  readonly failureCode?: ActivityFailureCode;
  readonly restored?: string;
  readonly outcome?: ActivityOutcome;
  readonly restart?: { readonly target: string; readonly kind: RestartRequired['kind']; readonly version?: string };
  readonly pkg?: string;
  readonly finishedAt: number;
}

export interface LiveState {
  readonly pending: Map<string, LiveAction>;
  readonly recent: LiveDone[];
  readonly runs: LiveRun[];
}

export interface LiveIntent {
  readonly action: string;
  readonly target: string;
  readonly kind: ActivityKind;
  readonly landing: LandingKind;
  readonly unit?: string;
  readonly name?: string;
  readonly verb?: MarketActionVerb;
  readonly origin?: string;
  readonly version?: string;
}

export interface LiveSnapshot {
  readonly activity: readonly ActivityEntry[];
  readonly restartRequired: readonly RestartRequired[];
  readonly reads: readonly ReadEntry[];
  readonly serverNow: number;
}

export function createLiveState(): LiveState {
  return { pending: new Map(), recent: [], runs: [] };
}

export function resetLive(state: LiveState): void {
  state.pending.clear();
  state.recent.length = 0;
  state.runs.length = 0;
}

function unitOfPkg(world: World, pkg: string): string {
  const installed = world.machine.modules.find((module) => module.pkg === pkg);
  if (installed !== undefined) return installed.unit;
  const name = pkg.split('/').pop() ?? pkg;
  return world.catalog?.manifests.find((manifest) => manifest.id === name)?.id ?? name;
}

function actionSpecOf(action: string) {
  return provisionActionSpecOf(action as ProvisionAction);
}

function bodyTextOf(body: Record<string, unknown> | undefined, key: string): string | undefined {
  const value = body?.[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function outcomeOf(input: {
  readonly action: string;
  readonly target: string;
  readonly unit?: string;
  readonly name?: string;
  readonly result?: 'installed' | 'removed';
  readonly version?: string;
}): ActivityOutcome | undefined {
  const { target, result } = input;
  if (result === undefined) return undefined;
  const kind = targetKindOf(target);
  const body = targetBodyOfKind(target, kind);
  if (body === undefined) return undefined;
  if (kind === 'unit') {
    const unit = input.unit ?? body;
    const state =
      result === 'removed'
        ? 'removed'
        : input.action === 'install' || input.action === 'install-bundle'
          ? 'installed'
          : 'updated';
    return { kind: 'module', unit, state, ...(input.version === undefined ? {} : { version: input.version }) };
  }
  if (kind === 'plugin') {
    return { kind: 'plugin', pkg: body, state: result === 'removed' ? 'removed' : 'updated' };
  }
  if (kind === 'shared') {
    return { kind: 'dependency', id: body, state: 'installed' };
  }
  if (kind === 'workbench' && body === 'self') {
    return { kind: 'workbench', state: 'pending-restart', ...(input.version === undefined ? {} : { version: input.version }) };
  }
  if (kind === 'spec') {
    return { kind: 'package', pkg: body, state: result };
  }
  return undefined;
}

function intentOf(
  action: string,
  target: string,
  extra: {
    readonly flowAction?: string;
    readonly verb?: MarketActionVerb;
    readonly unit?: string;
    readonly name?: string;
    readonly version?: string;
    readonly origin?: string;
  } = {},
): LiveIntent | undefined {
  const spec = actionSpecOf(action);
  if (spec === undefined) return undefined;
  const { flowAction, verb: askedVerb, ...fields } = extra;
  const verb = askedVerb ?? spec.meta.verb;
  const present = Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined),
  ) as Partial<LiveIntent>;
  return {
    action: flowAction ?? action,
    target,
    kind: spec.kindByVerb?.[verb] ?? spec.meta.kind,
    landing: spec.meta.landing,
    verb,
    ...present,
  };
}

export function liveIntentOf(world: World, body: Record<string, unknown> | undefined): LiveIntent | undefined {
  const action = typeof body?.action === 'string' ? body.action : '';
  const actionSpec = actionSpecOf(action);
  if (actionSpec === undefined) return undefined;
  const targetField = provisionTargetOf(actionSpec.action);
  const targetValue = bodyTextOf(body, targetField);
  const spec = targetField === 'spec' ? targetValue : bodyTextOf(body, 'spec');
  const ref = spec === undefined ? undefined : splitNpmSpec(spec);
  const specPkg = ref?.name;
  const specVersion = ref?.version;
  const unit =
    (targetField === 'unit' ? targetValue : undefined) ??
    bodyTextOf(body, 'unit') ??
    (specPkg === undefined ? undefined : unitOfPkg(world, specPkg));
  const name = (targetField === 'name' ? targetValue : undefined) ?? bodyTextOf(body, 'name');
  const id = (targetField === 'id' ? targetValue : undefined) ?? bodyTextOf(body, 'id');
  const origin = bodyTextOf(body, 'origin');
  const verb =
    typeof body?.verb === 'string' && isMarketActionVerb(body.verb) ? body.verb : undefined;
  if (action === 'install-version') {
    if (unit === undefined) return undefined;
    const installed = world.machine.modules.some((module) => module.unit === unit);
    return intentOf(
      action,
      installed
        ? provisionJournalTargetOf(action, { unit })
        : provisionJournalTargetOf(action, { spec, unit }),
      {
        flowAction: installed ? 'update' : undefined,
        verb,
        unit,
        version: specVersion,
      },
    );
  }
  if (action === 'install' || action === 'update' || action === 'uninstall' || action === 'update-bundle') {
    if (unit === undefined) return undefined;
    return intentOf(action, provisionJournalTargetOf(action, { unit }), {
      verb,
      unit,
      version: action === 'install' ? specVersion : undefined,
      origin: action === 'update' || action === 'update-bundle' ? origin : undefined,
    });
  }
  if (action === 'install-bundle') {
    if (specPkg === undefined || spec === undefined) return undefined;
    return intentOf(action, provisionJournalTargetOf(action, { spec }), {
      verb,
      version: specVersion,
    });
  }
  if (action === 'remove-bundle' || action === 'update-plugin' || action === 'uninstall-plugin') {
    if (name === undefined) return undefined;
    return intentOf(action, provisionJournalTargetOf(action, { name }), { verb, name });
  }
  if (action === 'update-dependency') {
    if (id === undefined) return undefined;
    return intentOf(action, provisionJournalTargetOf(action, { id }), { verb, name: id, origin });
  }
  if (action === 'update-workbench' || action === 'migrate-workbench') {
    return intentOf(action, provisionJournalTargetOf(action, {}), { verb });
  }
  return undefined;
}

function versionOf(world: World, unit: string | undefined): string {
  if (unit === undefined) return '';
  return world.machine.modules.find((module) => module.unit === unit)?.latest ?? '1.1.10';
}

export function beginLive(world: World, action: LiveAction): World {
  if (action.action !== 'update-workbench') return world;
  const version = world.machine.workbench.latest ?? world.machine.workbench.installed;
  return machineWorld(world, {
    selfUpdate: {
      state: 'running',
      busy: true,
      from: world.machine.workbench.installed,
      to: version,
      version,
      at: new Date().toISOString(),
    },
  });
}

function machineWorld(world: World, patch: Partial<World['machine']>): World {
  return { ...world, machine: { ...world.machine, ...patch } };
}

function replaceUnit(
  world: World,
  unit: string,
  module: InstalledModule | undefined,
  capability: CapabilityRow,
): World {
  const modules = world.machine.modules.filter((one) => one.unit !== unit);
  const capabilities = world.machine.capabilities.filter((one) => one.unit !== unit);
  return machineWorld(world, {
    modules: module === undefined ? modules : [...modules, module],
    capabilities: [...capabilities, capability],
  });
}

function moduleOf(world: World, unit: string, pkg: string, version: string): InstalledModule {
  const manifest = world.catalog?.manifests.find((one) => one.id === unit);
  return {
    unit,
    pkg,
    title: { zh: unit, en: unit },
    installed: version,
    latest: version,
    ...(manifest === undefined ? {} : { manifest }),
    packageModule: true,
    installable: true,
  };
}

export function applyFlowWorld(world: World, phase: FlowWorld): World {
  if (phase.kind === 'plugin') {
    const pkg = phase.pkg;
    if (pkg === undefined) return world;
    const plugins = world.machine.plugins.map((plugin) =>
      plugin.pkg === pkg
        ? { ...plugin, installed: phase.version ?? plugin.latest ?? plugin.installed, ...(phase.version === undefined ? {} : { latest: phase.version }) }
        : plugin,
    );
    return machineWorld(world, { plugins });
  }
  if (phase.kind === 'remove') {
    const unit = phase.unit;
    if (unit === undefined) return world;
    return replaceUnit(world, unit, undefined, { unit, status: 'missing', released: true, needs: [] });
  }
  if (phase.kind === 'needs') {
    const capabilities = world.machine.capabilities.map((row) =>
      row.unit === phase.unit
        ? {
            ...row,
            status: 'ok' as const,
            detail: undefined,
            needs: (row.needs ?? []).map((need) => ({
              ...need,
              status: 'ok' as const,
              detail: '已是最新',
              ...(need.latest === undefined ? {} : { installed: need.latest }),
            })),
          }
        : row,
    );
    return machineWorld(world, { capabilities });
  }
  if (phase.kind === 'update') {
    const version = phase.version;
    if (version === undefined) return world;
    const modules = world.machine.modules.map((module) =>
      module.unit === phase.unit ? { ...module, installed: version } : module,
    );
    return machineWorld(world, { modules });
  }
  const unit = phase.unit;
  if (unit === undefined) return world;
  const manuallyAdded = world.machine.modules.some((module) => module.unit === unit);
  if (manuallyAdded) return world;
  const version = phase.version ?? '1.0.0';
  return replaceUnit(world, unit, moduleOf(world, unit, phase.pkg ?? `@acme/${unit}`, version), {
    unit,
    status: 'ok',
    needs: [],
  });
}

export function recordJournaledFailure(
  state: LiveState,
  input: {
    readonly intent: LiveIntent;
    readonly requestId: string;
    readonly startedAt: number;
    readonly failure: string;
    readonly failureCode?: ActivityFailureCode;
    readonly verb?: MarketActionVerb;
    readonly origin?: string;
  },
): void {
  state.recent.push({
    requestId: input.requestId,
    action: input.intent.action,
    target: input.intent.target,
    kind: input.intent.kind,
    landing: input.intent.landing,
    ...(input.intent.unit === undefined ? {} : { unit: input.intent.unit }),
    ...(input.intent.name === undefined ? {} : { name: input.intent.name }),
    ...(input.verb === undefined ? {} : { verb: input.verb }),
    ...(input.origin === undefined ? {} : { origin: input.origin }),
    startedAt: input.startedAt,
    ms: 0,
    result: input.intent.kind === 'removing' ? 'removed' : 'installed',
    status: 'failed',
    application: 'failed',
    failure: input.failure,
    failureCode: input.failureCode ?? 'write-failed',
    finishedAt: Date.now(),
  });
}

export function startRun(input: {
  readonly requestId: string;
  readonly action: string;
  readonly flow: LiveFlow;
  readonly startedAt: number;
}): LiveRun {
  return {
    requestId: input.requestId,
    action: input.action,
    flow: input.flow,
    startedAt: input.startedAt,
    status: 'working',
    verb: input.flow.verb ?? actionSpecOf(input.action)?.meta.verb,
    ...(input.flow.origin === undefined ? {} : { origin: input.flow.origin }),
    reads: [],
  };
}

export function applyPhaseMachine(world: World, phase: FlowPhase): World {
  const workbench =
    phase.workbench === undefined ? undefined : { ...world.machine.workbench, ...phase.workbench };
  const selfUpdate = phase.selfUpdate;
  if (workbench === undefined && selfUpdate === undefined) return world;
  return machineWorld(world, {
    ...(workbench === undefined ? {} : { workbench }),
    ...(selfUpdate === undefined ? {} : { selfUpdate }),
  });
}

export function applyRunPhase(run: LiveRun, phase: FlowPhase, at: number): void {
  if (phase.status !== undefined) {
    run.status = phase.status;
    if (phase.status === 'succeeded' || phase.status === 'failed' || phase.status === 'cancelled' || phase.status === 'unconfirmed' || phase.status === 'overridden') {
      run.finishedAt = at;
    }
  }
  Object.assign(run, {
    ...(phase.failure === undefined ? {} : { failure: phase.failure }),
    ...(phase.failureCode === undefined ? {} : { failureCode: phase.failureCode }),
    ...(phase.restored === undefined ? {} : { restored: phase.restored }),
    ...(phase.outcome === undefined ? {} : { outcome: phase.outcome }),
    ...(phase.reason === undefined ? {} : { reason: phase.reason }),
    ...(phase.version === undefined ? {} : { version: phase.version }),
  });
  if (phase.result !== undefined) {
    run.result = phase.result;
    run.outcome ??= outcomeOf({
      action: run.action,
      target: run.flow.target,
      result: phase.result,
      ...(run.version === undefined ? {} : { version: run.version }),
    });
  }
  if (run.failureCode === undefined && run.status === 'failed') run.failureCode = 'write-failed';
  if (run.failureCode === undefined && run.status === 'unconfirmed') run.failureCode = 'confirmation-failed';
  if (phase.restart === null) {
    run.restart = undefined;
  } else if (phase.restart !== undefined) {
    run.restart = {
      target: phase.restart.target,
      kind: phase.restart.kind,
      state: 'pending',
      ...(phase.restart.version === undefined ? {} : { version: phase.restart.version }),
      since: at,
      requestId: run.requestId,
      reason: 'applied',
    };
  }
  for (const read of phase.reads ?? []) {
    const readId = `${run.requestId}:${read.purpose}:${run.reads.length}`;
    run.reads.push({
      ...read,
      readId,
      startedAt: at,
      ...(read.status === 'running' ? {} : { concludedAt: at }),
    });
  }
}

export function finishLive(
  world: World,
  action: LiveAction,
): { readonly world: World; readonly done: LiveDone } {
  const finishedAt = Date.now();
  const application: LiveDone['application'] =
    action.action === 'update' || action.action === 'update-bundle' || action.action === 'update-workbench'
      ? 'restart-required'
      : 'applied';
  const done = (
    result: LiveDone['result'],
    app: LiveDone['application'],
    version?: string,
    extra: Partial<LiveDone> = {},
  ): LiveDone => ({
    ...action,
    result,
    status: 'succeeded',
    application: app,
    outcome:
      outcomeOf({
        action: action.action,
        target: action.target,
        ...(action.unit === undefined ? {} : { unit: action.unit }),
        ...(action.name === undefined ? {} : { name: action.name }),
        result,
        ...(version === undefined ? {} : { version }),
      }) ?? { kind: 'package', pkg: action.target, state: result },
    ...(version === undefined ? {} : { version }),
    finishedAt,
    ...extra,
  });
  const restartOf = (version: string | undefined): LiveDone['restart'] => {
    if (application !== 'restart-required' || action.kind === 'removing' || targetKindOf(action.target) === 'workbench') {
      return undefined;
    }
    return {
      target: action.target,
      kind: targetKindOf(action.target) === 'plugin' ? 'plugin' : 'module',
      ...(version === undefined ? {} : { version }),
    };
  };
  const unit = action.unit;
  const name = action.name;
  if (action.action === 'install' || action.action === 'install-version') {
    if (unit === undefined) return { world, done: done('installed', 'applied') };
    const version = action.version ?? versionOf(world, unit);
    return {
      world: replaceUnit(
        world,
        unit,
        moduleOf(world, unit, `@acme/${unit}`, version),
        { unit, status: 'ok', needs: [] },
      ),
      done: done('installed', 'applied', version, { ...(restartOf(version) === undefined ? {} : { restart: restartOf(version) }) }),
    };
  }
  if (action.action === 'update' || action.action === 'update-bundle') {
    if (unit === undefined) return { world, done: done('installed', application) };
    const current = world.machine.modules.find((module) => module.unit === unit);
    const version = action.version ?? current?.latest ?? current?.installed;
    const modules = world.machine.modules.map((module) =>
      module.unit === unit ? { ...module, installed: version ?? module.installed } : module,
    );
    return {
      world: machineWorld(world, { modules }),
      done: done('installed', application, version, { ...(restartOf(version) === undefined ? {} : { restart: restartOf(version) }) }),
    };
  }
  if (action.action === 'uninstall') {
    if (unit === undefined) return { world, done: done('removed', 'applied') };
    return {
      world: replaceUnit(world, unit, undefined, { unit, status: 'missing', released: true, needs: [] }),
      done: done('removed', 'applied'),
    };
  }
  if (action.action === 'update-plugin' || action.action === 'uninstall-plugin') {
    const updating = action.action === 'update-plugin';
    if (name === undefined) return { world, done: done(updating ? 'installed' : 'removed', 'applied') };
    const plugins = updating
      ? world.machine.plugins.map((plugin) =>
          plugin.pkg === name ? { ...plugin, installed: plugin.latest ?? plugin.installed } : plugin,
        )
      : world.machine.plugins.filter((plugin) => plugin.pkg !== name);
    const version = updating ? world.machine.plugins.find((plugin) => plugin.pkg === name)?.latest : undefined;
    return { world: machineWorld(world, { plugins }), done: done(updating ? 'installed' : 'removed', 'applied', version) };
  }
  if (action.action === 'update-workbench') {
    const version = world.machine.workbench.latest ?? world.machine.workbench.installed;
    const workbench = {
      ...world.machine.workbench,
      installed: version,
      running: world.machine.workbench.installed,
      latest: version,
    };
    return {
      world: machineWorld(world, {
        workbench,
        selfUpdate: { state: 'pending-restart', version, at: new Date().toISOString() },
      }),
      done: done('installed', application, version),
    };
  }
  return { world, done: done('installed', application) };
}

function readEntryOf(run: LiveRun, read: FlowReadState): ReadEntry {
  const base = {
    readId: read.readId,
    requestId: run.requestId,
    purpose: read.purpose,
    scope: { mode: 'targets' as const, targets: [run.flow.target] },
    startedAt: read.startedAt,
    ...(read.concludedAt === undefined ? {} : { concludedAt: read.concludedAt }),
  };
  if (read.status === 'failed') return { ...base, status: 'failed', reason: read.reason ?? 'unknown' } as ReadEntry;
  if (read.status === 'completed') {
    return { ...base, status: 'completed', outcome: read.outcome ?? 'concluded' } as unknown as ReadEntry;
  }
  return { ...base, status: 'running' } as ReadEntry;
}

function compactEntry(input: {
  readonly requestId: string;
  readonly target: string;
  readonly kind: ActivityKind;
  readonly status: ActivityStatus;
  readonly landing: LandingKind;
  readonly startedAt: number;
  readonly label?: string | undefined;
  readonly verb?: MarketActionVerb | undefined;
  readonly origin?: string | undefined;
  readonly result?: 'installed' | 'removed' | undefined;
  readonly version?: string | undefined;
  readonly failure?: string | undefined;
  readonly failureCode?: ActivityFailureCode | undefined;
  readonly restored?: string | undefined;
  readonly outcome?: ActivityOutcome | undefined;
  readonly reason?: ReadReason | undefined;
  readonly selfUpdateAt?: number | undefined;
}): ActivityEntry {
  return Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== undefined),
  ) as unknown as ActivityEntry;
}

export function liveSnapshotOf(state: LiveState): LiveSnapshot {
  const activity: ActivityEntry[] = [];
  for (const action of state.pending.values()) {
    activity.push(
      compactEntry({
        requestId: action.requestId,
        target: action.target,
        kind: action.kind,
        status: 'working',
        landing: action.landing,
        startedAt: action.startedAt,
        verb: action.verb,
        origin: action.origin,
      }),
    );
  }
  for (const action of state.recent) {
    activity.push(
      compactEntry({
        requestId: action.requestId,
        target: action.target,
        kind: action.kind,
        status: action.status,
        landing: action.landing,
        startedAt: action.startedAt,
        verb: action.verb,
        origin: action.origin,
        result: action.status === 'awaiting-landing' ? undefined : action.result,
        version: action.version,
        failure: action.failure,
        failureCode: action.failureCode,
        restored: action.restored,
        outcome: action.outcome,
        selfUpdateAt: targetKindOf(action.target) === 'workbench' ? action.startedAt : undefined,
      }),
    );
  }
  for (const run of state.runs) {
    activity.push(
      compactEntry({
        requestId: run.requestId,
        target: run.flow.target,
        kind: run.flow.kind,
        status: run.status,
        landing: run.flow.landing,
        startedAt: run.startedAt,
        label: run.flow.label,
        verb: run.verb,
        origin: run.origin,
        result: run.status === 'succeeded' ? run.result : undefined,
        version: run.version,
        failure: run.failure,
        failureCode: run.failureCode,
        restored: run.restored,
        outcome: run.outcome,
        reason: run.reason as ReadReason | undefined,
        selfUpdateAt: targetKindOf(run.flow.target) === 'workbench' ? run.startedAt : undefined,
      }),
    );
  }
  const restartRequired: RestartRequired[] = [
    ...state.recent
      .filter((action) => action.restart !== undefined)
      .map((action): RestartRequired => ({
        target: (action.restart as NonNullable<LiveDone['restart']>).target,
        kind: (action.restart as NonNullable<LiveDone['restart']>).kind,
        state: 'pending',
        ...((action.restart as NonNullable<LiveDone['restart']>).version === undefined
          ? {}
          : { version: (action.restart as NonNullable<LiveDone['restart']>).version as string }),
        since: action.finishedAt,
        requestId: action.requestId,
        reason: 'applied',
      })),
    ...state.runs
      .filter((run) => run.restart !== undefined)
      .map((run) => run.restart as RestartRequired),
  ];
  const reads = state.runs.flatMap((run) => run.reads.map((read) => readEntryOf(run, read)));
  return {
    activity,
    restartRequired,
    reads,
    serverNow: state.pending.size > 0 || state.recent.length > 0 || state.runs.length > 0 ? Date.now() : 0,
  };
}
