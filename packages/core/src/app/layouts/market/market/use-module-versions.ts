import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { useFactRevision } from '@/shared/hooks/data/use-facts';
import { readInstalledPlugins, readModuleVersions, readWorkbenchVersion } from '@/shared/hooks/data/bundle-queries';
import { readMarketInstalled } from '@/shared/hooks/data/market-queries';
import { CAPABILITY_FACT } from '@/shared/hooks/runtime/use-capabilities';
import { workbenchCheckOf } from './workbench-check';
import { withMarketUpdates } from './market-version-merge';
import {
  createModuleVersionsStore,
  type InstalledReadOptions,
  type ModuleVersionsRead,
  type ModuleVersionsState,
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

function defaultStore() {
  return createModuleVersionsStore({
    readModuleVersions: (...args) => readModuleVersions(...args),
    readInstalledPlugins: (...args) => readInstalledPlugins(...args),
    readMarketInstalled: (...args) => readMarketInstalled(...args),
    readWorkbenchVersion: (...args) => readWorkbenchVersion(...args),
  });
}

let store = defaultStore();

export function bumpModuleVersionsEpoch(): void {
  store.bumpEpoch();
}

export function moduleVersionsValue(): ModuleVersionsState {
  return store.value();
}

export function resetModuleVersions(): void {
  store = defaultStore();
}

export function subscribeModuleVersions(listener: () => void): () => void {
  return store.subscribe(listener);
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
  return store.reload({ check: true, force, fresh, scope });
}

export function runInstalledRead(options: InstalledReadOptions = {}): Promise<void> {
  return store.reload({ fresh: options.fresh === true });
}

export function invalidateMarketSource(): void {
  store.invalidateMarketSource();
}

export function refreshMarketSource(): Promise<void> {
  return store.refreshMarketSource();
}

export function runWorkbenchVersionCheck(force = true): Promise<boolean | null> {
  return store.checkWorkbench(force);
}

export function useModuleVersions(): ModuleVersionsView {
  const value = useSyncExternalStore(subscribeModuleVersions, moduleVersionsValue);
  const factRev = useFactRevision(CAPABILITY_FACT);

  useEffect(() => {
    void runInstalledRead();
  }, [factRev]);

  const reload = useCallback((options?: ModuleVersionsRead): void => {
    if (options?.check === true) {
      void runModuleVersionsRead(options.force === true, options.fresh === true, options.scope ?? 'all');
      return;
    }
    void runInstalledRead({ fresh: options?.fresh === true });
  }, []);

  return {
    ...value,
    checking: moduleVersionsChecking(value),
    workbenchCheck: workbenchCheckOf(value),
    reload,
  };
}
