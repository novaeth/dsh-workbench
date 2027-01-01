import type { PostResource, PostWrite, RouteTable } from '@dsh-workbench/shared/host-internal/runtime';
import type { ProvisionHandler } from '@dsh-workbench/shared/host-internal/supply';
import type {
  ContextRenderer,
  LongTaskTreeRuns,
  UnitCall,
  UnitMountResult,
} from '@dsh-workbench/shared/host-internal/unit';
import { declaredNotesOf, type MountedUnit, type UnitsPlan } from './mount-units';
import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import { claimsOf, createClaimTable } from './unit-claims';
import type { HostUnit } from './unit-registry';
import { LOG_PREFIX, logLineOf } from '@dsh-workbench/shared/host-internal/text';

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

export type MountFailureStage = 'conflict' | 'mount' | 'register';

const MOUNT_FAILURE_STAGE_LABEL: Readonly<Record<MountFailureStage, string>> = {
  conflict: '冲突，已移除这一份',
  mount: '初始化阶段',
  register: '注册阶段',
};

export function mountFailureMessageOf(id: string, reason: string, stage: MountFailureStage): string {
  return `${LOG_PREFIX} ${id} 模块启动失败（${MOUNT_FAILURE_STAGE_LABEL[stage]}）：${reason}`;
}

export function applyPlanFailures(
  failures: readonly { readonly id: string; readonly reason: string }[],
  sinks: PlanFailureSinks,
): void {
  for (const failure of failures) {
    sinks.note(failure.id, failure.reason);
    sinks.warn(mountFailureMessageOf(failure.id, failure.reason, 'conflict'));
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
  const claimTable = createClaimTable();
  let channelUndo: Array<(() => void) | undefined> = [];
  const warn = deps.warn ?? ((): void => undefined);
  const { routes, renderers } = deps;

  const factsOfUnit = (unit: string): readonly string[] => [...(routesOfUnitMap.get(unit) ?? []), 'capability'];
  const factsOf = (unit: string, call: UnitCall): readonly string[] =>
    factsOfMap.get(unit)?.(call) ?? factsOfUnit(unit);

  function recordFailure(host: HostUnit, reason: string, stage: MountFailureStage): void {
    const id = host.manifest.id;
    mountFailures.set(host.unit, { reason, host });
    deps.onFailure?.(id, reason);
    warn(mountFailureMessageOf(id, reason, stage));
  }

  function registerItem(item: MountedUnit): void {
    const unit = item.host.manifest.id;
    const result = item.result;
    const prefs = result.prefs === undefined ? [] : [result.prefs];
    const actions = result.actions ?? [];
    const gate = result.gate;
    const provision = result.provision;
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
      claimTable.release(unit);
      if (item.treeRuns !== undefined && longTaskRuns.get(unit) === item.treeRuns) longTaskRuns.delete(unit);
    };
    const heldClaims = claimsOf(item, { routes, renderers });
    const conflict = claimTable.conflictOf(heldClaims);
    if (conflict !== undefined) {
      release(true);
      recordFailure(item.host, conflict, 'conflict');
      return;
    }
    if (item.readiness.missingSoft.length > 0) {
      warn(logLineOf(`${item.host.unit} 模块降级：缺 ${item.readiness.missingSoft.join(', ')}`));
    }
    try {
      claimTable.apply(unit, heldClaims);
      if (result.factsOf !== undefined) {
        factsFn = result.factsOf;
        factsOfMap.set(unit, factsFn);
      }
      const routeKeys = Object.keys(result.routes);
      if (routeKeys.length > 0) {
        routesOfUnit = routeKeys;
        routesOfUnitMap.set(unit, routesOfUnit);
      }
      toolDisposers = result.registerTools();
      gateOff = gate?.subscribe(() => deps.onGateChange?.());
      if (item.treeRuns !== undefined) longTaskRuns.set(unit, item.treeRuns);
    } catch (error) {
      release(true);
      recordFailure(item.host, messageOf(error), 'register');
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
    let plan: UnitsPlan;
    try {
      plan = deps.mount(host, longTaskRuns);
    } catch (error) {
      recordFailure(host, messageOf(error), 'mount');
      return;
    }
    for (const item of plan.skipped) {
      warn(logLineOf(`${item.id} 模块缺必需依赖，跳过：${item.missing.join(', ')}`));
    }
    for (const failure of plan.failed) {
      failure.release();
      recordFailure(failure.host, failure.reason, 'conflict');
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
        warn(logLineOf(`${binding.label} 这条写通道没接上：${messageOf(error)}`));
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
    ownerOf: (resource) => claimTable.ownerOf(resource),
    gates: () =>
      [...mounted.values()].flatMap((record) => (record.gate === undefined ? [] : [record.gate])),
    declaredNotes: () => declaredNotesOf([...mounted.values()]),
    warmReads: () => [...mounted.values()].flatMap((record) => record.warmReads()),
    dispose,
  };
}
