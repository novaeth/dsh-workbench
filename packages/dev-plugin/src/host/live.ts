import type {
  ActivityEntry,
  ActivityKind,
  ActivityStatus,
  LandingKind,
  ReadEntry,
  ReadReason,
  RestartRequired,
} from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { CapabilityRow, InstalledModule, World } from '@dsh-workbench/testkit';

export interface FlowRead {
  readonly purpose: 'landing' | 'global' | 'verification';
  readonly status: 'running' | 'failed' | 'completed';
  readonly reason?: ReadReason;
  readonly outcome?: 'landed' | 'not-landed' | 'confirmed' | 'not-installed' | 'unchecked' | 'concluded';
}

export interface FlowWorld {
  readonly kind: 'install' | 'update' | 'remove' | 'needs';
  readonly unit: string;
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
  readonly reason?: ReadReason;
  readonly result?: 'installed' | 'removed';
  readonly version?: string;
  readonly reads?: readonly FlowRead[];
  readonly restart?: { readonly target: string; readonly kind: RestartRequired['kind']; readonly version?: string } | null;
  readonly world?: FlowWorld;
  readonly respond?: FlowResponse;
  readonly onCancel?: boolean;
}

export interface LiveFlow {
  readonly target: string;
  readonly kind: ActivityKind;
  readonly landing: LandingKind;
  readonly label?: string;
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
  failure?: string;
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
  readonly startedAt: number;
  readonly ms: number;
}

export interface LiveDone extends LiveAction {
  readonly result: 'installed' | 'removed';
  readonly status: 'succeeded' | 'failed' | 'awaiting-landing';
  readonly application: 'applied' | 'restart-required' | 'failed' | 'cancelled';
  readonly failure?: string;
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

function intentOf(
  action: string,
  target: string,
  kind: ActivityKind,
  landing: LandingKind,
  extra: { readonly unit?: string; readonly name?: string; readonly version?: string } = {},
): LiveIntent {
  return { action, target, kind, landing, ...extra };
}

export function liveIntentOf(world: World, body: Record<string, unknown> | undefined): LiveIntent | undefined {
  const action = typeof body?.action === 'string' ? body.action : '';
  const spec = typeof body?.spec === 'string' && body.spec !== '' ? body.spec : undefined;
  const specVersion = spec === undefined ? undefined : spec.slice(spec.lastIndexOf('@') + 1);
  const specPkg = spec === undefined ? undefined : spec.slice(0, spec.lastIndexOf('@'));
  const unit =
    typeof body?.unit === 'string' && body.unit !== ''
      ? body.unit
      : specPkg === undefined
        ? undefined
        : unitOfPkg(world, specPkg);
  const name = typeof body?.name === 'string' && body.name !== '' ? body.name : undefined;
  const id = typeof body?.id === 'string' && body.id !== '' ? body.id : undefined;
  if (action === 'install-version' && unit !== undefined) {
    const installed = world.machine.modules.some((module) => module.unit === unit);
    return intentOf(installed ? 'update' : action, `unit:${unit}`, installed ? 'updating' : 'installing', 'version', {
      unit,
      ...(specVersion === undefined ? {} : { version: specVersion }),
    });
  }
  if (action === 'install' || action === 'install-version') {
    if (unit === undefined) return undefined;
    return intentOf(action, `unit:${unit}`, 'installing', action === 'install-version' ? 'version' : 'roster', {
      unit,
      ...(specVersion === undefined ? {} : { version: specVersion }),
    });
  }
  if (action === 'install-bundle') {
    if (specPkg === undefined || specPkg === '') return undefined;
    return intentOf(action, `spec:${spec}`, 'installing', 'roster', {
      ...(specVersion === undefined ? {} : { version: specVersion }),
    });
  }
  if (action === 'update' || action === 'update-bundle') {
    return unit === undefined ? undefined : intentOf(action, `unit:${unit}`, 'updating', 'version', { unit });
  }
  if (action === 'uninstall') {
    return unit === undefined ? undefined : intentOf(action, `unit:${unit}`, 'removing', 'removal', { unit });
  }
  if (action === 'remove-bundle') {
    return name === undefined ? undefined : intentOf(action, `spec:${name}`, 'removing', 'removal', { name });
  }
  if (action === 'update-dependency') {
    return id === undefined ? undefined : intentOf(action, `shared:lib:${id}`, 'updating-deps', 'dependency', { name: id });
  }
  if (action === 'update-plugin') {
    return name === undefined ? undefined : intentOf(action, `plugin:${name}`, 'updating', 'plugin', { name });
  }
  if (action === 'uninstall-plugin') {
    return name === undefined ? undefined : intentOf(action, `plugin:${name}`, 'removing', 'plugin', { name });
  }
  if (action === 'update-workbench' || action === 'migrate-workbench') {
    return intentOf(
      action,
      'workbench:self',
      action === 'migrate-workbench' ? 'migrating' : 'updating',
      action === 'migrate-workbench' ? 'migration' : 'workbench',
    );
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
  if (phase.kind === 'remove') {
    return replaceUnit(world, phase.unit, undefined, { unit: phase.unit, status: 'missing', released: true, needs: [] });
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
  const manuallyAdded = world.machine.modules.some((module) => module.unit === phase.unit);
  if (manuallyAdded) return world;
  const version = phase.version ?? '1.0.0';
  return replaceUnit(
    world,
    phase.unit,
    moduleOf(world, phase.unit, phase.pkg ?? `@acme/${phase.unit}`, version),
    { unit: phase.unit, status: 'ok', needs: [] },
  );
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
    reads: [],
  };
}

export function applyRunPhase(run: LiveRun, phase: FlowPhase, at: number): void {
  if (phase.status !== undefined) {
    run.status = phase.status;
    if (phase.status === 'succeeded' || phase.status === 'failed' || phase.status === 'cancelled' || phase.status === 'unconfirmed' || phase.status === 'overridden') {
      run.finishedAt = at;
    }
  }
  if (phase.failure !== undefined) run.failure = phase.failure;
  if (phase.reason !== undefined) run.reason = phase.reason;
  if (phase.result !== undefined) run.result = phase.result;
  if (phase.version !== undefined) run.version = phase.version;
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
    ...(version === undefined ? {} : { version }),
    finishedAt,
    ...extra,
  });
  const restartOf = (version: string | undefined): LiveDone['restart'] => {
    if (application !== 'restart-required' || action.kind === 'removing' || action.target === 'workbench:self') {
      return undefined;
    }
    return {
      target: action.target,
      kind: action.target.startsWith('plugin:') ? 'plugin' : 'module',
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

export function liveSnapshotOf(state: LiveState): LiveSnapshot {
  const activity: ActivityEntry[] = [];
  for (const action of state.pending.values()) {
    activity.push({
      requestId: action.requestId,
      target: action.target,
      kind: action.kind,
      status: 'working',
      landing: action.landing,
      startedAt: action.startedAt,
    });
  }
  for (const action of state.recent) {
    activity.push({
      requestId: action.requestId,
      target: action.target,
      kind: action.kind,
      status: action.status,
      landing: action.landing,
      startedAt: action.startedAt,
      ...(action.status === 'awaiting-landing' ? {} : { result: action.result }),
      ...(action.version === undefined ? {} : { version: action.version }),
      ...(action.failure === undefined ? {} : { failure: action.failure }),
    });
  }
  for (const run of state.runs) {
    activity.push({
      requestId: run.requestId,
      target: run.flow.target,
      kind: run.flow.kind,
      status: run.status,
      landing: run.flow.landing,
      startedAt: run.startedAt,
      ...(run.flow.label === undefined ? {} : { label: run.flow.label }),
      ...(run.status === 'succeeded' && run.result !== undefined ? { result: run.result } : {}),
      ...(run.version === undefined ? {} : { version: run.version }),
      ...(run.failure === undefined ? {} : { failure: run.failure }),
      ...(run.reason === undefined ? {} : { reason: run.reason as ReadReason }),
    });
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
