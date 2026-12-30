import type { ShellLongTaskRow, UnitManifest } from '@dsh-workbench/shared';
import type { DiscoverPayload } from '@dsh-workbench/shared/contract/protocol/market-index';
import type { PreflightSnapshot } from '@dsh-workbench/shared/host-internal/supply';
import type { WorkbenchSelfUpdate } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import {
  emptyWorld,
  transport,
  world,
  type BundleState,
  type CapabilityRow,
  type CatalogState,
  type Faults,
  type InstalledModule,
  type WorkbenchState,
  type World,
  type Writes,
} from '@dsh-workbench/testkit';
import addModuleScenes from './scenes/add-module.json';
import bootGateScenes from './scenes/boot-gate.json';
import longTaskScenes from './scenes/long-task.json';
import marketReadFailureScenes from './scenes/market-read-failure.json';
import marketSlowScenes from './scenes/market-slow.json';
import marketMatrixScenes from './scenes/market-matrix.json';
import marketWorkbenchScenes from './scenes/market-workbench.json';
import marketScenes from './scenes/market.json';
import transportScenes from './scenes/transport.json';
import panelConfigScenes from './scenes/panel-config.json';
import panelScenes from './scenes/panel.json';
import stateFaultScenes from './scenes/state-faults.json';
import marketIntermediateScenes from './scenes/market-intermediate.json';
import marketProgressScenes from './scenes/market-progress.json';
import type { LiveFlow } from './live';
import { MARKET_AUDIT_SCENES } from './market-audit';

interface GeneratedModule {
  readonly unit: string;
  readonly pkg: string;
  readonly title: { readonly zh: string; readonly en?: string };
  readonly installed: string;
  readonly latest?: string;
  readonly local?: boolean;
  readonly refused?: readonly string[];
  readonly manifest: UnitManifest;
  readonly packageModule: boolean;
  readonly installable: boolean;
}

interface GeneratedScene {
  readonly id: string;
  readonly label: string;
  readonly note: string;
  readonly group?: string | undefined;
  readonly catalog: CatalogState;
  readonly modules: readonly GeneratedModule[];
  readonly workbench: WorkbenchState;
  readonly selfUpdate?: WorkbenchSelfUpdate;
  readonly panels: {
    readonly units: readonly { readonly id: string; readonly shown: boolean; readonly source: 'default' | 'user'; readonly order?: number; readonly hasCard?: boolean }[];
    readonly plugins: readonly { readonly pkg: string; readonly title?: string; readonly shown: boolean; readonly source: 'default' | 'user'; readonly name?: string }[];
    readonly defaults: readonly string[];
    readonly own: boolean;
    readonly changed: Readonly<Record<string, number>>;
    readonly withdrawnUnits?: readonly string[];
  };
  readonly plugins: readonly { readonly pkg: string; readonly name?: string }[];
  readonly unreadable?: readonly { readonly pkg: string; readonly reason: string }[];
  readonly capabilities: readonly CapabilityRow[];
  readonly preflight: PreflightSnapshot;
  readonly faults: Faults;
  readonly writes: Writes;
  readonly bundle?: BundleState;
  readonly longTasks?: readonly ShellLongTaskRow[];
  readonly detail?: { readonly unit: string; readonly id: string } | undefined;
  readonly snapshot?: Record<string, unknown> | undefined;
  readonly discover?: DiscoverPayload | undefined;
}

interface GeneratedFile {
  readonly scenes: readonly GeneratedScene[];
}

function pluginRowsOf(
  plugins: GeneratedScene['panels']['plugins'],
): GeneratedScene['panels']['plugins'] {
  return plugins.map((row) => ({
    pkg: row.pkg,
    ...(row.title === undefined ? {} : { title: row.title }),
    shown: row.shown,
    source: row.source,
  }));
}

const data = {
  scenes: [
    ...marketReadFailureScenes,
    ...marketSlowScenes,
    ...marketMatrixScenes,
    ...marketWorkbenchScenes,
    ...marketScenes,
    ...transportScenes,
    ...panelScenes,
    ...panelConfigScenes,
    ...addModuleScenes,
    ...bootGateScenes,
    ...longTaskScenes,
    ...stateFaultScenes,
    ...marketIntermediateScenes,
    ...marketProgressScenes,
  ],
} as unknown as GeneratedFile;

export interface Scene {
  readonly id: string;
  readonly label: string;
  readonly note?: string | undefined;
  readonly group?: string | undefined;
  readonly detail?: { readonly unit: string; readonly id: string } | undefined;
  readonly snapshot?: Record<string, unknown> | undefined;
  readonly discover?: DiscoverPayload | undefined;
  readonly flows?: Readonly<Record<string, LiveFlow>> | undefined;
  readonly world: World;
}

function defined<T extends Record<string, unknown>>(values: T): Partial<T> {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)) as Partial<T>;
}

const generated: readonly Scene[] = data.scenes.map((item) => ({
  id: item.id,
  label: item.label,
  note: item.note,
  ...defined({ group: item.group, detail: item.detail, snapshot: item.snapshot, discover: item.discover }),
  world: world({
    provenance: transport('由 dev-fixtures 旧场景反建（2026-11-28）'),
    modules: item.modules as readonly InstalledModule[],
    plugins: item.plugins,
    capabilities: item.capabilities,
    workbench: { ...item.workbench },
    preflight: item.preflight,
    catalog: item.catalog,
    ...(item.selfUpdate === undefined ? {} : { selfUpdate: item.selfUpdate }),
    workspaces: [
      {
        id: 'demo',
        path: '/workspace/dsh-workbench',
        units: item.panels.units.map((row) => ({ unit: row.id, shown: row.shown, source: row.source, ...(row.order === undefined ? {} : { order: row.order }), ...(row.hasCard === undefined ? {} : { hasCard: row.hasCard }) })),
        plugins: pluginRowsOf(item.panels.plugins),
        ...{
          defaults: item.panels.defaults,
          changed: item.panels.changed,
          own: item.panels.own,
        },
        ...(item.panels.withdrawnUnits === undefined
          ? {}
          : { withdrawnUnits: item.panels.withdrawnUnits }),
      },
    ],
    faults: item.faults,
    writes: item.writes,
    bundle: item.bundle ?? {},
    longTasks: item.longTasks ?? [],
    ...(item.unreadable === undefined ? {} : { unreadable: item.unreadable }),
  }),
}));

export const REAL_SCENE: Scene = {
  id: 'real',
  label: '真实（走真宿主）',
  note: '不接管：所有路由回到真宿主',
  world: emptyWorld(),
};

export const SCENES: readonly Scene[] = [...generated, ...MARKET_AUDIT_SCENES, REAL_SCENE];

export function sceneById(id: string): Scene | undefined {
  return SCENES.find((scene) => scene.id === id);
}
