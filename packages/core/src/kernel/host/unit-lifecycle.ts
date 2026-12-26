import type {
  ContextRenderer,
  LongTaskTreeRuns,
  RouteTable,
  UnitCall,
  UnitMountResult,
} from '@dsh-workbench/shared/host';
import { applyPlanFailures, failureReasonOf, type UnitsPlan } from './mount-units';
import type { HostUnit } from './unit-registry';

export interface MountedItem {
  readonly host: HostUnit;
  readonly plan: UnitsPlan;
  readonly result: UnitMountResult;
}

interface MountedRecord extends MountedItem {
  readonly toolDisposers: readonly (() => void)[];
  readonly gateOff: (() => void) | undefined;
}

export interface MountFailure {
  readonly reason: string;
  readonly host: HostUnit;
}

export interface UnitLifecycleDeps {
  readonly mount: (host: HostUnit, longTaskRuns: Map<string, LongTaskTreeRuns>) => UnitsPlan;
  readonly routes: RouteTable;
  readonly renderers: Map<string, ContextRenderer>;
  readonly onFailure?: ((unit: string, reason: string) => void) | undefined;
  readonly onRecovered?: ((unit: string) => void) | undefined;
  readonly onGateChange?: (() => void) | undefined;
  readonly warn?: ((message: string) => void) | undefined;
}

export interface UnitLifecycle {
  readonly mounted: ReadonlyMap<string, MountedItem>;
  readonly longTaskRuns: Map<string, LongTaskTreeRuns>;
  readonly factsOfMap: ReadonlyMap<string, (call: UnitCall) => readonly string[] | undefined>;
  sync(hosts: readonly HostUnit[]): void;
  failureOf(unit: string): MountFailure | undefined;
  factsOf(unit: string, call: UnitCall): readonly string[];
  factsOfUnit(unit: string): readonly string[];
  ownerOf(resource: string): string | undefined;
  dispose(): void;
}

export function createUnitLifecycle(deps: UnitLifecycleDeps): UnitLifecycle {
  const mounted = new Map<string, MountedRecord>();
  const mountFailures = new Map<string, MountFailure>();
  const longTaskRuns = new Map<string, LongTaskTreeRuns>();
  const factsOfMap = new Map<string, (call: UnitCall) => readonly string[] | undefined>();
  const routesOfUnitMap = new Map<string, readonly string[]>();
  const ownersMap = new Map<string, string>();
  const warn = deps.warn ?? ((): void => undefined);
  const { routes, renderers } = deps;

  const factsOfUnit = (unit: string): readonly string[] => [...(routesOfUnitMap.get(unit) ?? []), 'capability'];
  const factsOf = (unit: string, call: UnitCall): readonly string[] =>
    factsOfMap.get(unit)?.(call) ?? factsOfUnit(unit);

  function unmountUnit(id: string): void {
    const item = mounted.get(id);
    if (item === undefined) return;
    mounted.delete(id);
    mountFailures.delete(id);
    deps.onRecovered?.(id);
    for (const dispose of item.toolDisposers) dispose?.();
    item.gateOff?.();
    item.plan.disposeLongTasks();
    for (const route of Object.keys(item.plan.routes)) delete routes[route];
    for (const kind of item.plan.contextRenderers.keys()) renderers.delete(kind);
    for (const unit of item.plan.factsOf.keys()) factsOfMap.delete(unit);
    for (const unit of item.plan.routesOfUnit.keys()) routesOfUnitMap.delete(unit);
    for (const resource of item.plan.owners.keys()) ownersMap.delete(resource);
  }

  function mountUnit(host: HostUnit): void {
    const id = host.unit;
    let one: UnitsPlan;
    try {
      one = deps.mount(host, longTaskRuns);
    } catch (error) {
      const reason = failureReasonOf(error);
      mountFailures.set(id, { reason, host });
      deps.onFailure?.(id, reason);
      warn(`[dsh-workbench] ${id} 模块启动失败（初始化阶段）：${reason}`);
      return;
    }
    for (const item of one.skipped) {
      warn(`[dsh-workbench] ${item.id} 模块缺必需依赖，跳过：${item.missing.join(', ')}`);
    }
    applyPlanFailures(one.failed, {
      note: (unit, reason) => {
        mountFailures.set(unit, { reason, host });
        deps.onFailure?.(unit, reason);
      },
      warn,
    });
    const slot = one.mounted[0];
    if (slot === undefined) {
      one.disposeLongTasks();
      return;
    }
    if (slot.readiness.missingSoft.length > 0) {
      warn(`[dsh-workbench] ${host.unit} 模块降级：缺 ${slot.readiness.missingSoft.join(', ')}`);
    }
    const added: string[] = [];
    let toolDisposers: readonly (() => void)[] = [];
    let gateOff: (() => void) | undefined;
    try {
      Object.assign(routes, one.routes);
      added.push(...Object.keys(one.routes));
      for (const [kind, render] of one.contextRenderers) renderers.set(kind, render);
      for (const [unit, fn] of one.factsOf) factsOfMap.set(unit, fn);
      for (const [unit, list] of one.routesOfUnit) routesOfUnitMap.set(unit, list);
      for (const [resource, unit] of one.owners) ownersMap.set(resource, unit);
      toolDisposers = slot.result.registerTools();
      gateOff = one.gate?.subscribe(() => deps.onGateChange?.());
      mounted.set(host.unit, { host, plan: one, result: slot.result, toolDisposers, gateOff });
      mountFailures.delete(id);
      deps.onRecovered?.(id);
    } catch (error) {
      for (const dispose of toolDisposers) dispose?.();
      gateOff?.();
      slot.rollbackTools();
      for (const route of added) delete routes[route];
      for (const kind of one.contextRenderers.keys()) renderers.delete(kind);
      for (const unit of one.factsOf.keys()) factsOfMap.delete(unit);
      for (const unit of one.routesOfUnit.keys()) routesOfUnitMap.delete(unit);
      for (const [resource, unit] of one.owners) {
        if (ownersMap.get(resource) === unit) ownersMap.delete(resource);
      }
      one.disposeLongTasks();
      const reason = failureReasonOf(error);
      mountFailures.set(id, { reason, host });
      deps.onFailure?.(id, reason);
      warn(`[dsh-workbench] ${id} 模块启动失败（注册阶段）：${reason}`);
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
  }

  function dispose(): void {
    for (const id of [...mounted.keys()]) unmountUnit(id);
  }

  return {
    mounted,
    longTaskRuns,
    factsOfMap,
    sync,
    failureOf: (unit) => mountFailures.get(unit),
    factsOf,
    factsOfUnit,
    ownerOf: (resource) => ownersMap.get(resource),
    dispose,
  };
}
