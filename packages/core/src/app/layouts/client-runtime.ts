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
import { createLifetime } from '@/kernel/client/store-kit';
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
import {
  createSidebarPrefsRuntime,
  installSidebarPrefsRuntime,
  type SidebarPrefsRuntime,
} from '@/app/layouts/sidebar/sidebar-prefs-runtime';
import {
  createRecentSeatsRuntime,
  installRecentSeatsRuntime,
  type RecentSeatsRuntime,
} from '@/app/layouts/sidebar/recent/recent-seats';
import {
  createMarketSnapshotGuardRuntime,
  installMarketSnapshotGuardRuntime,
  type MarketSnapshotGuardRuntime,
} from '@/app/layouts/market/hooks/market-snapshot-guard';
import {
  createFactTransportRuntime,
  installFactTransportRuntime,
  type FactTransportRuntime,
} from '@/shared/hooks/data/fact-transport';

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
  readonly sidebarPrefs: SidebarPrefsRuntime;
  readonly recentSeats: RecentSeatsRuntime;
  readonly marketSnapshotGuard: MarketSnapshotGuardRuntime;
  readonly factTransport: FactTransportRuntime;
  dispose(): void;
}

export function createClientRuntime(): ClientRuntime {
  const parts = {
    longTasks: createShellLongTasksRuntime(), capabilities: createRuntimeCapabilitiesRuntime(), panelState: createPanelStateRuntime(), readGate: createDataReadGateRuntime(), marketToasts: createMarketToastRuntime(),
    navigation: createLongTaskNavigationRuntime(), boardFact: createBoardFactRuntime(), marketActions: createMarketActionRuntimeSlot(), moduleVersions: createModuleVersionsRuntime(), marketTab: createMarketTabRuntime(),
    marketTransient: createMarketTransientRuntime(), panelHints: createPanelHintsRuntime(), entryReport: createEntryReportRuntime(), bootOk: createBootOkRuntime(), capabilityStore: createCapabilityStore(),
    apiResource: createApiResourceRuntime(), contextChips: createContextChipsRuntime(), writeSession: createWriteSessionRuntime(), localeText: createLocaleTextRuntime(), sidebarEdition: createSidebarEditionRuntime(),
    sidebarPrefs: createSidebarPrefsRuntime(), recentSeats: createRecentSeatsRuntime(), marketSnapshotGuard: createMarketSnapshotGuardRuntime(), factTransport: createFactTransportRuntime(),
  };
  const lifetime = createLifetime();
  lifetime.onDispose(() => {
    for (const part of Object.values(parts)) part.dispose();
  });
  return {
    ...parts,
    dispose: () => {
      lifetime.dispose();
    },
  };
}

const clientSlot = createRuntimeSlot(createClientRuntime());

type ClientPartInstallers = {
  readonly [Key in keyof Omit<ClientRuntime, 'dispose'>]: (part: ClientRuntime[Key]) => void;
};

const CLIENT_PART_INSTALLERS: ClientPartInstallers = {
  longTasks: installShellLongTasksRuntime,
  capabilities: installRuntimeCapabilitiesRuntime,
  panelState: installPanelStateRuntime,
  readGate: installDataReadGateRuntime,
  marketToasts: installMarketToastRuntime,
  navigation: installLongTaskNavigationRuntime,
  boardFact: installBoardFactRuntime,
  marketActions: installMarketActionRuntimeSlot,
  moduleVersions: installModuleVersionsRuntime,
  marketTab: installMarketTabRuntime,
  marketTransient: installMarketTransientRuntime,
  panelHints: installPanelHintsRuntime,
  entryReport: installEntryReportRuntime,
  bootOk: installBootOkRuntime,
  capabilityStore: installCapabilityStore,
  apiResource: installApiResourceRuntime,
  contextChips: installContextChipsRuntime,
  writeSession: installWriteSessionRuntime,
  localeText: installLocaleTextRuntime,
  sidebarEdition: installSidebarEditionRuntime,
  sidebarPrefs: installSidebarPrefsRuntime,
  recentSeats: installRecentSeatsRuntime,
  marketSnapshotGuard: installMarketSnapshotGuardRuntime,
  factTransport: installFactTransportRuntime,
};

export function installClientRuntime(runtime: ClientRuntime): void {
  clientSlot.install(runtime);
  for (const key of Object.keys(CLIENT_PART_INSTALLERS) as (keyof ClientPartInstallers)[]) {
    (CLIENT_PART_INSTALLERS[key] as (part: unknown) => void)(runtime[key]);
  }
}

export function disposeClientRuntime(): void {
  clientSlot.current().dispose();
}
