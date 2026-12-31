import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { useFactRevision } from '@/shared/hooks/data/use-facts';
import { readInstalledPlugins, readModuleVersions, readWorkbenchVersion } from '@/shared/hooks/data/bundle-queries';
import { readMarketInstalled } from '@/shared/hooks/data/market-queries';
import { CAPABILITY_FACT } from '@/shared/hooks/runtime/use-capabilities';
import { createRuntimeSlot } from '@/kernel/client/runtime-slot';
import { workbenchCheckOf } from './workbench-check';
import { withMarketUpdates } from './market-version-merge';
import {
  createModuleVersionsStore,
  type InstalledReadOptions,
  type ModuleVersionsRead,
  type ModuleVersionsState,
  type ModuleVersionsStore,
  type VersionsScope,
} from './module-versions-store';

export { withMarketUpdates };
export type {
  InstalledReadOptions,
  ModuleVersionsRead,
  ModuleVersionsState,
  VersionsCheck,
  VersionsPart,
  VersionsReadFailureSource,
  VersionsScope,
} from './module-versions-store';

export interface ModuleVersionsView extends ModuleVersionsState {
  readonly checking: boolean;
  reload(options?: ModuleVersionsRead): void;
}

export interface ModuleVersionsRuntime {
  readonly store: ModuleVersionsStore;
  dispose(): void;
}

export function createModuleVersionsRuntime(): ModuleVersionsRuntime {
  const store = createModuleVersionsStore({
    readModuleVersions: (...args) => readModuleVersions(...args),
    readInstalledPlugins: (...args) => readInstalledPlugins(...args),
    readMarketInstalled: (...args) => readMarketInstalled(...args),
    readWorkbenchVersion: (...args) => readWorkbenchVersion(...args),
  });
  return { store, dispose: () => undefined };
}

const slot = createRuntimeSlot(createModuleVersionsRuntime());

export function installModuleVersionsRuntime(runtime: ModuleVersionsRuntime): void {
  slot.install(runtime);
}

export function bumpModuleVersionsEpoch(): void {
  slot.current().store.bumpEpoch();
}

export function moduleVersionsValue(): ModuleVersionsState {
  return slot.current().store.value();
}

export function subscribeModuleVersions(listener: () => void): () => void {
  return slot.current().store.subscribe(listener);
}

export function moduleVersionsCheckedAt(now: ModuleVersionsState): number | null {
  const at = [now.modulesCheck.checkedAt, now.pluginsCheck.checkedAt].filter(
    (one): one is number => one !== null,
  );
  return at.length === 0 ? null : Math.max(...at);
}

export function moduleVersionsChecking(value: ModuleVersionsState): boolean {
  return value.allChecking || value.modulesCheck.checking || value.pluginsCheck.checking;
}

export function runModuleVersionsRead(
  force = false,
  fresh = false,
  scope: VersionsScope = 'all',
): Promise<void> {
  return slot.current().store.reload({ check: true, force, fresh, scope });
}

export function runInstalledRead(options: InstalledReadOptions = {}): Promise<void> {
  return slot.current().store.reload({ fresh: options.fresh === true });
}

export function invalidateMarketSource(): void {
  slot.current().store.invalidateMarketSource();
}

export function refreshMarketSource(): Promise<void> {
  return slot.current().store.refreshMarketSource();
}

export function runWorkbenchVersionCheck(force = true): Promise<boolean | null> {
  return slot.current().store.checkWorkbench(force);
}

export function useModuleVersions(): ModuleVersionsView {
  const value = useSyncExternalStore(subscribeModuleVersions, moduleVersionsValue);
  const factRev = useFactRevision(CAPABILITY_FACT);

  useEffect(() => {
    void runInstalledRead();
  }, [factRev]);

  const reload = useCallback((options?: ModuleVersionsRead): void => {
    void slot.current().store.reload(options);
  }, []);

  return {
    ...value,
    checking: moduleVersionsChecking(value),
    workbenchCheck: workbenchCheckOf(value),
    reload,
  };
}
