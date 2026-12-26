import type {
  ContextRenderer,
  LongTaskTreeRuns,
  PostResource,
  PostWrite,
  ProvisionHandler,
  RouteTable,
  UnitCall,
  UnitMountResult,
} from '@dsh-workbench/shared/host';
import {
  declaredNotesOf,
  failureReasonOf,
  type MountedUnit,
  type UnitsPlan,
} from './mount-units';
import type { HostUnit } from './unit-registry';

export interface MountedItem {
  readonly host: HostUnit;
  readonly result: UnitMountResult;
}

export interface MountFailure {
  readonly reason: string;
  readonly host: HostUnit;
}

export type PostWriteListener = (resource: string, write: PostWrite) => void;

export interface PostResources {
  readonly prefs: readonly PostResource[];
  readonly actions: readonly PostResource[];
  readonly provision?: ProvisionHandler | undefined;
}

export interface PostChannelBinding {
  readonly label: string;
  register(): () => void;
}

export interface PostChannelSource {
  bindings(resources: PostResources, wrote: PostWriteListener | undefined): readonly PostChannelBinding[];
}

export interface PlanFailureSinks {
  readonly note: (unit: string, reason: string) => void;
  readonly warn: (message: string) => void;
}

export function applyPlanFailures(
  failures: readonly { readonly id: string; readonly reason: string }[],
  sinks: PlanFailureSinks,
): void {
  for (const failure of failures) {
    sinks.note(failure.id, failure.reason);
    sinks.warn(`[dsh-workbench] ${failure.id} 模块启动失败，已移除这一份：${failure.reason}`);
  }
}

export interface UnitLifecycleDeps {
  readonly mount: (host: HostUnit, longTaskRuns: Map<string, LongTaskTreeRuns>) => UnitsPlan;
  readonly routes: RouteTable;
  readonly renderers: Map<string, ContextRenderer>;
  readonly onFailure?: ((unit: string, reason: string) => void) | undefined;
  readonly onRecovered?: ((unit: string) => void) | undefined;
  readonly onGateChange?: (() => void) | undefined;
  readonly warn?: ((message: string) => void) | undefined;
  readonly postChannels?: PostChannelSource | undefined;
  readonly wrote?: PostWriteListener | undefined;
}

export interface UnitLifecycle {
  sync(hosts: readonly HostUnit[]): void;
  mountedOf(unit: string): MountedItem | undefined;
  longTaskRuns(): ReadonlyMap<string, LongTaskTreeRuns>;
  failureOf(unit: string): MountFailure | undefined;
  factsOf(unit: string, call: UnitCall): readonly string[];
  declaredFactsOf(unit: string, call: UnitCall): readonly string[] | undefined;
  factsOfUnit(unit: string): readonly string[];
  ownerOf(resource: string): string | undefined;
  gates(): readonly NonNullable<UnitMountResult['gate']>[];
  declaredNotes(): ReadonlySet<string>;
  warmReads(): readonly (readonly string[])[];
  dispose(): void;
}

interface NamedResource {
  readonly resource: string;
  handle(payload: unknown): unknown;
}

interface MountedRecord {
  readonly item: MountedItem;
  readonly declaredNotes: ReadonlySet<string>;
  readonly prefs: readonly NamedResource[];
  readonly actions: readonly NamedResource[];
  readonly provision: ProvisionHandler | undefined;
  readonly gate: UnitMountResult['gate'];
  readonly warmReads: () => readonly (readonly string[])[];
  release(): void;
}

function warmReadsOf(declare: UnitMountResult['warmReads']): () => readonly (readonly string[])[] {
  if (declare === undefined) return () => [];
  return () => {
    const seen = new Set<string>();
    const reads: (readonly string[])[] = [];
    for (const read of declare()) {
      const key = read.join(' ');
      if (seen.has(key)) continue;
      seen.add(key);
      reads.push(read);
    }
    return reads;
  };
}

export function createUnitLifecycle(deps: UnitLifecycleDeps): UnitLifecycle {
  const mounted = new Map<string, MountedRecord>();
  const mountFailures = new Map<string, MountFailure>();
  const longTaskRuns = new Map<string, LongTaskTreeRuns>();
  const factsOfMap = new Map<string, (call: UnitCall) => readonly string[] | undefined>();
  const routesOfUnitMap = new Map<string, readonly string[]>();
  const ownersMap = new Map<string, string>();
  const routeOwners = new Map<string, string>();
  const prefOwners = new Map<string, string>();
  const actionOwners = new Map<string, string>();
  const contextOwners = new Map<string, string>();
  let gateOwner: string | undefined;
  let provisionOwner: string | undefined;
  let channelUndo: Array<(() => void) | undefined> = [];
  const warn = deps.warn ?? ((): void => undefined);
  const { routes, renderers } = deps;

  const factsOfUnit = (unit: string): readonly string[] => [...(routesOfUnitMap.get(unit) ?? []), 'capability'];
  const factsOf = (unit: string, call: UnitCall): readonly string[] =>
    factsOfMap.get(unit)?.(call) ?? factsOfUnit(unit);

  function reject(host: HostUnit, id: string, reason: string): void {
    applyPlanFailures([{ id, reason }], {
      note: (unit, why) => {
        mountFailures.set(host.unit, { reason: why, host });
        deps.onFailure?.(unit, why);
      },
      warn,
    });
  }

  function conflictOf(item: MountedUnit): string | undefined {
    const unit = item.host.manifest.id;
    const result = item.result;
    for (const key of Object.keys(result.routes)) {
      if (key !== unit && !key.startsWith(`${unit}/`)) {
        return (
          `路由名要住在自己那一格的命名空间里（${unit} 或 ${unit}/…）：${key} 不属于 ${unit} —— ` +
          `装 / 升 / 卸时点名不到它，那个模块的数据会停在旧值`
        );
      }
      const previous = routeOwners.get(key);
      if (previous !== undefined) {
        return `路由名冲突：${key} 由模块 ${previous} 与 ${unit} 同时声明`;
      }
    }
    const prefs = result.prefs === undefined ? [] : [result.prefs];
    const prefClash = prefs.find((entry) => prefOwners.has(entry.resource));
    if (prefClash !== undefined) {
      return `偏好资源名冲突：${prefClash.resource} 由模块 ${prefOwners.get(prefClash.resource)} 与 ${unit} 同时声明`;
    }
    const actions = result.actions ?? [];
    const actionClash = actions.find((entry) => actionOwners.has(entry.resource));
    if (actionClash !== undefined) {
      return `动作资源名冲突：${actionClash.resource} 由模块 ${actionOwners.get(actionClash.resource)} 与 ${unit} 同时声明`;
    }
    if (result.gate !== undefined && gateOwner !== undefined) {
      return `启停闸门只能有一个提供者，现在是：${gateOwner}、${unit}`;
    }
    if (result.provision !== undefined && provisionOwner !== undefined) {
      return `机器供给只能有一个提供者，现在是：${provisionOwner}、${unit}`;
    }
    const context = result.context;
    if (context !== undefined) {
      const kindClash = context.kinds.find((kind) => contextOwners.has(kind));
      if (kindClash !== undefined) {
        return `对话引用的 kind 冲突：${kindClash} 由模块 ${contextOwners.get(kindClash)} 与 ${unit} 同时认领`;
      }
    }
    return undefined;
  }

  function registerItem(item: MountedUnit): void {
    const unit = item.host.manifest.id;
    const result = item.result;
    const prefs = result.prefs === undefined ? [] : [result.prefs];
    const actions = result.actions ?? [];
    const context = result.context;
    const gate = result.gate;
    const provision = result.provision;
    const appliedRoutes: string[] = [];
    const appliedPrefs: string[] = [];
    const appliedActions: string[] = [];
    const appliedKinds: string[] = [];
    let factsFn: ((call: UnitCall) => readonly string[] | undefined) | undefined;
    let routesOfUnit: readonly string[] | undefined;
    let toolDisposers: readonly (() => void)[] = [];
    let gateOff: (() => void) | undefined;
    let released = false;
    const release = (rollback = false): void => {
      if (released) return;
      released = true;
      if (rollback) item.rollbackTools();
      else for (const dispose of toolDisposers) dispose?.();
      gateOff?.();
      item.disposeLongTasks();
      if (factsFn !== undefined && factsOfMap.get(unit) === factsFn) factsOfMap.delete(unit);
      if (routesOfUnit !== undefined && routesOfUnitMap.get(unit) === routesOfUnit) routesOfUnitMap.delete(unit);
      for (const key of appliedRoutes) {
        if (routeOwners.get(key) === unit) {
          routeOwners.delete(key);
          delete routes[key];
        }
      }
      for (const resource of appliedPrefs) {
        if (prefOwners.get(resource) === unit) prefOwners.delete(resource);
      }
      for (const resource of appliedActions) {
        if (actionOwners.get(resource) === unit) actionOwners.delete(resource);
      }
      for (const resource of [...appliedRoutes, ...appliedPrefs, ...appliedActions]) {
        if (ownersMap.get(resource) === unit) ownersMap.delete(resource);
      }
      for (const kind of appliedKinds) {
        if (contextOwners.get(kind) === unit) {
          contextOwners.delete(kind);
          renderers.delete(kind);
        }
      }
      if (gateOwner === unit) gateOwner = undefined;
      if (provisionOwner === unit) provisionOwner = undefined;
      if (item.treeRuns !== undefined && longTaskRuns.get(unit) === item.treeRuns) longTaskRuns.delete(unit);
    };
    const conflict = conflictOf(item);
    if (conflict !== undefined) {
      release(true);
      reject(item.host, unit, conflict);
      return;
    }
    if (item.readiness.missingSoft.length > 0) {
      warn(`[dsh-workbench] ${item.host.unit} 模块降级：缺 ${item.readiness.missingSoft.join(', ')}`);
    }
    try {
      for (const [key, handler] of Object.entries(result.routes)) {
        routes[key] = handler;
        routeOwners.set(key, unit);
        ownersMap.set(key, unit);
        appliedRoutes.push(key);
      }
      for (const entry of prefs) {
        prefOwners.set(entry.resource, unit);
        ownersMap.set(entry.resource, unit);
        appliedPrefs.push(entry.resource);
      }
      for (const entry of actions) {
        actionOwners.set(entry.resource, unit);
        ownersMap.set(entry.resource, unit);
        appliedActions.push(entry.resource);
      }
      if (gate !== undefined) gateOwner = unit;
      if (provision !== undefined) provisionOwner = unit;
      if (context !== undefined) {
        for (const kind of context.kinds) {
          contextOwners.set(kind, unit);
          renderers.set(kind, (ref) => context.render(ref));
          appliedKinds.push(kind);
        }
      }
      if (result.factsOf !== undefined) {
        factsFn = result.factsOf;
        factsOfMap.set(unit, factsFn);
      }
      if (appliedRoutes.length > 0) {
        routesOfUnit = [...appliedRoutes];
        routesOfUnitMap.set(unit, routesOfUnit);
      }
      toolDisposers = result.registerTools();
      gateOff = gate?.subscribe(() => deps.onGateChange?.());
      if (item.treeRuns !== undefined) longTaskRuns.set(unit, item.treeRuns);
    } catch (error) {
      release(true);
      const reason = failureReasonOf(error);
      mountFailures.set(item.host.unit, { reason, host: item.host });
      deps.onFailure?.(unit, reason);
      warn(`[dsh-workbench] ${unit} 模块启动失败（注册阶段）：${reason}`);
      return;
    }
    mounted.set(item.host.unit, {
      item: { host: item.host, result },
      declaredNotes: item.declaredNotes,
      prefs,
      actions,
      provision,
      gate,
      warmReads: warmReadsOf(result.warmReads),
      release,
    });
    mountFailures.delete(item.host.unit);
    deps.onRecovered?.(item.host.unit);
  }

  function unmountUnit(id: string): void {
    const item = mounted.get(id);
    if (item === undefined) return;
    mounted.delete(id);
    mountFailures.delete(id);
    deps.onRecovered?.(id);
    item.release();
  }

  function mountUnit(host: HostUnit): void {
    const id = host.unit;
    let plan: UnitsPlan;
    try {
      plan = deps.mount(host, longTaskRuns);
    } catch (error) {
      const reason = failureReasonOf(error);
      mountFailures.set(id, { reason, host });
      deps.onFailure?.(id, reason);
      warn(`[dsh-workbench] ${id} 模块启动失败（初始化阶段）：${reason}`);
      return;
    }
    for (const item of plan.skipped) {
      warn(`[dsh-workbench] ${item.id} 模块缺必需依赖，跳过：${item.missing.join(', ')}`);
    }
    for (const failure of plan.failed) {
      failure.release();
      reject(failure.host, failure.id, failure.reason);
    }
    for (const item of plan.mounted) {
      registerItem(item);
    }
  }

  function releasePostChannels(): void {
    for (const dispose of channelUndo.reverse()) dispose?.();
    channelUndo = [];
  }

  function postResourcesOf(): PostResources {
    const records = [...mounted.values()];
    return {
      prefs: records.flatMap((record) =>
        record.prefs.map((entry) => ({ ...entry, unit: record.item.host.manifest.id })),
      ),
      actions: records.flatMap((record) =>
        record.actions.map((entry) => ({ ...entry, unit: record.item.host.manifest.id })),
      ),
      provision: records.find((record) => record.provision !== undefined)?.provision,
    };
  }

  function applyPostChannels(): void {
    releasePostChannels();
    const source = deps.postChannels;
    if (source === undefined) return;
    for (const binding of source.bindings(postResourcesOf(), deps.wrote)) {
      try {
        channelUndo.push(binding.register());
      } catch (error) {
        warn(`[dsh-workbench] ${binding.label} 这条写通道没接上：${failureReasonOf(error)}`);
      }
    }
  }

  function sync(hosts: readonly HostUnit[]): void {
    const present = new Set(hosts.map((host) => host.unit));
    for (const id of [...mounted.keys()]) {
      if (!present.has(id)) unmountUnit(id);
    }
    for (const id of [...mountFailures.keys()]) {
      if (!present.has(id)) {
        mountFailures.delete(id);
        deps.onRecovered?.(id);
      }
    }
    for (const host of hosts) {
      if (mounted.has(host.unit)) continue;
      const already = mountFailures.get(host.unit);
      if (already !== undefined && already.host === host) continue;
      mountUnit(host);
    }
    applyPostChannels();
  }

  function dispose(): void {
    for (const id of [...mounted.keys()]) unmountUnit(id);
    releasePostChannels();
  }

  return {
    sync,
    mountedOf: (unit) => mounted.get(unit)?.item,
    longTaskRuns: () => longTaskRuns,
    failureOf: (unit) => mountFailures.get(unit),
    factsOf,
    declaredFactsOf: (unit, call) => factsOfMap.get(unit)?.(call),
    factsOfUnit,
    ownerOf: (resource) => ownersMap.get(resource),
    gates: () =>
      [...mounted.values()].flatMap((record) => (record.gate === undefined ? [] : [record.gate])),
    declaredNotes: () => declaredNotesOf([...mounted.values()]),
    warmReads: () => [...mounted.values()].flatMap((record) => record.warmReads()),
    dispose,
  };
}
