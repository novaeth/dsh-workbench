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
} from '@/app/layouts/rightbar/market-state/market-action-toast';
import {
  createMarketActionRuntimeSlot,
  installMarketActionRuntimeSlot,
  type MarketActionRuntimeSlot,
} from '@/app/layouts/rightbar/market-state/market-action-runtime';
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
  dispose(): void;
}

export function createClientRuntime(): ClientRuntime {
  const longTasks = createShellLongTasksRuntime(), capabilities = createRuntimeCapabilitiesRuntime();
  const panelState = createPanelStateRuntime(), readGate = createDataReadGateRuntime();
  const marketToasts = createMarketToastRuntime(), navigation = createLongTaskNavigationRuntime();
  const boardFact = createBoardFactRuntime(), marketActions = createMarketActionRuntimeSlot();
  const moduleVersions = createModuleVersionsRuntime();
  let disposed = false;
  return {
    longTasks,
    capabilities,
    panelState,
    readGate,
    marketToasts,
    navigation,
    boardFact,
    marketActions,
    moduleVersions,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      for (const part of [
        longTasks, capabilities, panelState, readGate, marketToasts,
        navigation, boardFact, marketActions, moduleVersions,
      ]) {
        part.dispose();
      }
    },
  };
}

const clientSlot = createRuntimeSlot(createClientRuntime());

export function installClientRuntime(runtime: ClientRuntime): void {
  clientSlot.install(runtime);
  installShellLongTasksRuntime(runtime.longTasks); installRuntimeCapabilitiesRuntime(runtime.capabilities);
  installPanelStateRuntime(runtime.panelState); installDataReadGateRuntime(runtime.readGate);
  installMarketToastRuntime(runtime.marketToasts); installLongTaskNavigationRuntime(runtime.navigation);
  installBoardFactRuntime(runtime.boardFact); installMarketActionRuntimeSlot(runtime.marketActions);
  installModuleVersionsRuntime(runtime.moduleVersions);
}

export function disposeClientRuntime(): void {
  clientSlot.current().dispose();
}
