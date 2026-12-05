import type { ActivityEntry, RestartRequired } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { CapabilityRow, InstalledModule, World } from '@dsh-workbench/testkit';

type LiveKind = 'installing' | 'updating' | 'removing';
type LiveLanding = 'roster' | 'version' | 'removal' | 'workbench' | 'plugin';

export interface LiveAction {
  readonly requestId: string;
  readonly action: string;
  readonly target: string;
  readonly kind: LiveKind;
  readonly landing: LiveLanding;
  readonly unit?: string;
  readonly name?: string;
  readonly version?: string;
  readonly startedAt: number;
  readonly ms: number;
}

export interface LiveDone extends LiveAction {
  readonly result: 'installed' | 'removed';
  readonly version?: string;
  readonly application: 'applied' | 'restart-required';
  readonly finishedAt: number;
}

export interface LiveState {
  readonly pending: Map<string, LiveAction>;
  readonly recent: LiveDone[];
}

export interface LiveIntent {
  readonly action: string;
  readonly target: string;
  readonly kind: LiveKind;
  readonly landing: LiveLanding;
  readonly unit?: string;
  readonly name?: string;
}

export interface LiveSnapshot {
  readonly activity: readonly ActivityEntry[];
  readonly restartRequired: readonly RestartRequired[];
  readonly serverNow: number;
}

export function createLiveState(): LiveState {
  return { pending: new Map(), recent: [] };
}

export function resetLive(state: LiveState): void {
  state.pending.clear();
  state.recent.length = 0;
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
  kind: LiveKind,
  landing: LiveLanding,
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
  if (action === 'update') {
    return unit === undefined ? undefined : intentOf(action, `unit:${unit}`, 'updating', 'version', { unit });
  }
  if (action === 'uninstall') {
    return unit === undefined ? undefined : intentOf(action, `unit:${unit}`, 'removing', 'removal', { unit });
  }
  if (action === 'update-plugin') {
    return name === undefined ? undefined : intentOf(action, `plugin:${name}`, 'updating', 'plugin', { name });
  }
  if (action === 'uninstall-plugin') {
    return name === undefined ? undefined : intentOf(action, `plugin:${name}`, 'removing', 'plugin', { name });
  }
  if (action === 'update-workbench') {
    return intentOf(action, 'workbench:self', 'updating', 'workbench', name === undefined ? {} : { name });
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

function finishWith(
  world: World,
  done: LiveDone,
  patch?: Partial<World['machine']>,
): { readonly world: World; readonly done: LiveDone } {
  return { world: patch === undefined ? world : machineWorld(world, patch), done };
}

export function finishLive(world: World, action: LiveAction): { readonly world: World; readonly done: LiveDone } {
  const finishedAt = Date.now();
  const done = (result: LiveDone['result'], application: LiveDone['application'], version?: string): LiveDone => ({
    ...action,
    result,
    application,
    ...(version === undefined ? {} : { version }),
    finishedAt,
  });
  const unit = action.unit;
  const name = action.name;
  const missing = (result: LiveDone['result'], application: LiveDone['application']): { readonly world: World; readonly done: LiveDone } =>
    finishWith(world, done(result, application));
  if (action.action === 'install' || action.action === 'install-version') {
    if (unit === undefined) return missing('installed', 'applied');
    const manifest = world.catalog?.manifests.find((one) => one.id === unit);
    const version = action.version ?? versionOf(world, unit);
    const module: InstalledModule = {
      unit,
      pkg: `@acme/${unit}`,
      title: { zh: unit, en: unit },
      installed: version,
      latest: version,
      ...(manifest === undefined ? {} : { manifest }),
      packageModule: true,
      installable: true,
    };
    return finishWith(
      replaceUnit(world, unit, module, { unit, status: 'ok', needs: [] }),
      done('installed', 'applied', version),
    );
  }
  if (action.action === 'update') {
    if (unit === undefined) return missing('installed', 'restart-required');
    const current = world.machine.modules.find((module) => module.unit === unit);
    const version = action.version ?? current?.latest ?? current?.installed;
    const modules = world.machine.modules.map((module) =>
      module.unit === unit ? { ...module, installed: version ?? module.installed } : module,
    );
    return finishWith(machineWorld(world, { modules }), done('installed', 'restart-required', version));
  }
  if (action.action === 'uninstall') {
    if (unit === undefined) return missing('removed', 'applied');
    return finishWith(
      replaceUnit(world, unit, undefined, { unit, status: 'missing', released: true, needs: [] }),
      done('removed', 'applied'),
    );
  }
  if (action.action === 'update-plugin') {
    if (name === undefined) return missing('installed', 'applied');
    const plugins = world.machine.plugins.map((plugin) =>
      plugin.pkg === name ? { ...plugin, installed: plugin.latest ?? plugin.installed } : plugin,
    );
    const version = world.machine.plugins.find((plugin) => plugin.pkg === name)?.latest;
    return finishWith(machineWorld(world, { plugins }), done('installed', 'applied', version));
  }
  if (action.action === 'uninstall-plugin') {
    if (name === undefined) return missing('removed', 'applied');
    const plugins = world.machine.plugins.filter((plugin) => plugin.pkg !== name);
    return finishWith(machineWorld(world, { plugins }), done('removed', 'applied'));
  }
  if (action.action === 'update-workbench') {
    const version = world.machine.workbench.latest ?? world.machine.workbench.installed;
    const workbench = {
      ...world.machine.workbench,
      installed: version,
      running: world.machine.workbench.installed,
      latest: version,
    };
    return finishWith(
      machineWorld(world, {
        workbench,
        selfUpdate: { state: 'pending-restart', version, at: new Date().toISOString() },
      }),
      done('installed', 'restart-required', version),
    );
  }
  return finishWith(world, done('installed', 'applied'));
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
      status: 'succeeded',
      landing: action.landing,
      startedAt: action.startedAt,
      result: action.result,
      ...(action.version === undefined ? {} : { version: action.version }),
    });
  }
  const restartRequired: RestartRequired[] = state.recent
    .filter((action) => action.application === 'restart-required' && action.target.startsWith('unit:'))
    .map((action) => ({
      target: action.target,
      kind: 'module',
      state: 'pending',
      ...(action.version === undefined ? {} : { version: action.version }),
      since: action.finishedAt,
      requestId: action.requestId,
      reason: 'applied',
    }));
  return {
    activity,
    restartRequired,
    serverNow: state.pending.size > 0 || state.recent.length > 0 ? Date.now() : 0,
  };
}
