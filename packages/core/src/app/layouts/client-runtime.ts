import {
  createShellLongTasksRuntime,
  installShellLongTasksRuntime,
  type ShellLongTasksRuntime,
} from '@/shared/hooks/data/use-shell-long-tasks';
import {
  createDataReadGateRuntime,
  installDataReadGateRuntime,
  type DataReadGateRuntime,
} from '@/shared/hooks/data/data-read-gate';
import {
  createLongTaskNavigationRuntime,
  installLongTaskNavigationRuntime,
  type LongTaskNavigationRuntime,
} from '@/shared/hooks/data/long-task-navigation';
import {
  createRuntimeCapabilitiesRuntime,
  installRuntimeCapabilitiesRuntime,
  type RuntimeCapabilitiesRuntime,
} from '@/shared/hooks/runtime/use-runtime-capabilities';
import {
  createPanelStateRuntime,
  installPanelStateRuntime,
  type PanelStateRuntime,
} from '@/shared/hooks/runtime/panel-state-report';
import {
  createMarketToastRuntime,
  installMarketToastRuntime,
  type MarketToastRuntime,
} from '@/app/layouts/market/market-state/market-action-toast';
import {
  createMarketActionRuntimeSlot,
  installMarketActionRuntimeSlot,
  type MarketActionRuntimeSlot,
} from '@/app/layouts/market/market-state/market-action-runtime';
import {
  createBoardFactRuntime,
  installBoardFactRuntime,
  type BoardFactRuntime,
} from '@/app/layouts/rightbar/board/board-fact';
import { createRuntimeSlot } from '@/kernel/client/runtime-slot';
import {
  createModuleVersionsRuntime,
  installModuleVersionsRuntime,
  type ModuleVersionsRuntime,
} from '@/app/layouts/market/market/use-module-versions';
import {
  createMarketTabRuntime,
  installMarketTabRuntime,
  type MarketTabRuntime,
} from '@/app/layouts/market/market/market-tab';
import {
  createMarketTransientRuntime,
  installMarketTransientRuntime,
  type MarketTransientRuntime,
} from '@/app/layouts/market/market-state/market-transient-state';
import {
  createPanelHintsRuntime,
  installPanelHintsRuntime,
  type PanelHintsRuntime,
} from '@/app/layouts/panel-hint';
import {
  createEntryReportRuntime,
  installEntryReportRuntime,
  type EntryReportRuntime,
} from '@/shared/hooks/runtime/entry-report';
import {
  createBootOkRuntime,
  installBootOkRuntime,
  type BootOkRuntime,
} from '@/shared/hooks/runtime/boot-ok';
import {
  createCapabilityStore,
  installCapabilityStore,
  type CapabilityStore,
} from '@/shared/hooks/runtime/capability-store';
import {
  createApiResourceRuntime,
  installApiResourceRuntime,
  type ApiResourceRuntime,
} from '@/shared/hooks/data/api-resource-runtime';
import {
  createContextChipsRuntime,
  installContextChipsRuntime,
  type ContextChipsRuntime,
} from '@/shared/api/context-chips-runtime';
import {
  createWriteSessionRuntime,
  installWriteSessionRuntime,
  type WriteSessionRuntime,
} from '@/shared/hooks/runtime/write-session';
import {
  createLocaleTextRuntime,
  installLocaleTextRuntime,
  type LocaleTextRuntime,
} from '@/shared/hooks/runtime/locale-text';
import {
  createSidebarEditionRuntime,
  installSidebarEditionRuntime,
  type SidebarEditionRuntime,
} from '@/app/layouts/sidebar/edition';

export interface ClientRuntime {
  readonly longTasks: ShellLongTasksRuntime;
  readonly capabilities: RuntimeCapabilitiesRuntime;
  readonly panelState: PanelStateRuntime;
  readonly readGate: DataReadGateRuntime;
  readonly marketToasts: MarketToastRuntime;
  readonly navigation: LongTaskNavigationRuntime;
  readonly boardFact: BoardFactRuntime;
  readonly marketActions: MarketActionRuntimeSlot;
  readonly moduleVersions: ModuleVersionsRuntime;
  readonly marketTab: MarketTabRuntime;
  readonly marketTransient: MarketTransientRuntime;
  readonly panelHints: PanelHintsRuntime;
  readonly entryReport: EntryReportRuntime;
  readonly bootOk: BootOkRuntime;
  readonly capabilityStore: CapabilityStore;
  readonly apiResource: ApiResourceRuntime;
  readonly contextChips: ContextChipsRuntime;
  readonly writeSession: WriteSessionRuntime;
  readonly localeText: LocaleTextRuntime;
  readonly sidebarEdition: SidebarEditionRuntime;
  dispose(): void;
}

export function createClientRuntime(): ClientRuntime {
  const parts = {
    longTasks: createShellLongTasksRuntime(), capabilities: createRuntimeCapabilitiesRuntime(), panelState: createPanelStateRuntime(), readGate: createDataReadGateRuntime(), marketToasts: createMarketToastRuntime(),
    navigation: createLongTaskNavigationRuntime(), boardFact: createBoardFactRuntime(), marketActions: createMarketActionRuntimeSlot(), moduleVersions: createModuleVersionsRuntime(), marketTab: createMarketTabRuntime(),
    marketTransient: createMarketTransientRuntime(), panelHints: createPanelHintsRuntime(), entryReport: createEntryReportRuntime(), bootOk: createBootOkRuntime(), capabilityStore: createCapabilityStore(),
    apiResource: createApiResourceRuntime(), contextChips: createContextChipsRuntime(), writeSession: createWriteSessionRuntime(), localeText: createLocaleTextRuntime(), sidebarEdition: createSidebarEditionRuntime(),
  };
  let disposed = false;
  return {
    ...parts,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      for (const part of Object.values(parts)) part.dispose();
    },
  };
}

const clientSlot = createRuntimeSlot(createClientRuntime());

export function installClientRuntime(runtime: ClientRuntime): void {
  clientSlot.install(runtime);
  const {
    longTasks, capabilities, panelState, readGate, marketToasts, navigation, boardFact,
    marketActions, moduleVersions, marketTab, marketTransient, panelHints, entryReport,
    bootOk, capabilityStore, apiResource, contextChips, writeSession, localeText, sidebarEdition,
  } = runtime;
  installShellLongTasksRuntime(longTasks); installRuntimeCapabilitiesRuntime(capabilities); installPanelStateRuntime(panelState); installDataReadGateRuntime(readGate); installMarketToastRuntime(marketToasts);
  installLongTaskNavigationRuntime(navigation); installBoardFactRuntime(boardFact); installMarketActionRuntimeSlot(marketActions); installModuleVersionsRuntime(moduleVersions); installMarketTabRuntime(marketTab);
  installMarketTransientRuntime(marketTransient); installPanelHintsRuntime(panelHints); installEntryReportRuntime(entryReport); installBootOkRuntime(bootOk); installCapabilityStore(capabilityStore);
  installApiResourceRuntime(apiResource); installContextChipsRuntime(contextChips); installWriteSessionRuntime(writeSession); installLocaleTextRuntime(localeText); installSidebarEditionRuntime(sidebarEdition);
}

export function disposeClientRuntime(): void {
  clientSlot.current().dispose();
}
