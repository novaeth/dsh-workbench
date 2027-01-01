import type { ModuleSummary } from '@dsh-workbench/shared';
import { marketCapabilityUsable, type BoardModule } from '@dsh-workbench/shared';
import type { CapabilityMap } from '@/shared/hooks/runtime/use-capabilities';
import type { PanelPluginUnit, PanelUnit } from '../../market/shared/use-panels';

type UsableValue = CapabilityMap[string] | boolean;

export type SelectableUsable =
  | Readonly<Record<string, UsableValue>>
  | ReadonlyMap<string, UsableValue>
  | null;

function usableOf(value: UsableValue | undefined): boolean {
  return typeof value === 'boolean' ? value : marketCapabilityUsable(value);
}

function usableValueOf(usable: SelectableUsable, id: string): UsableValue | undefined {
  if (usable === null) return undefined;
  if (usable instanceof Map) return usable.get(id);
  return (usable as Readonly<Record<string, UsableValue>>)[id];
}

export interface SelectableUnit {
  readonly id: string;
  readonly shown: boolean;
}

export interface PanelRow {
  readonly id: string;
  readonly titleKey?: string;
  readonly title?: string;
  readonly plugin: boolean;
  readonly hasCard?: boolean;
  readonly shown: boolean;
  readonly usable?: boolean;
  readonly source: 'default' | 'user';
}

export function available(capability: CapabilityMap[string] | undefined): boolean {
  return marketCapabilityUsable(capability);
}

export function panelDropTarget(
  rows: readonly { readonly shown: boolean; readonly hasCard?: boolean }[],
  index: number | null,
): number | null {
  if (index === null) return null;
  const row = rows[index];
  return row?.shown === true && row.hasCard !== false ? index : null;
}

export function rowAtPoint(
  boxes: readonly { readonly top: number; readonly bottom: number }[],
  y: number,
): number | null {
  const last = boxes.length - 1;
  for (let at = 0; at <= last; at += 1) {
    const box = boxes[at];
    const next = boxes[at + 1];
    if (box === undefined) continue;
    const end = next === undefined ? box.bottom : next.top;
    if (y >= box.top && (next === undefined ? y <= end : y < end)) return at;
  }
  return null;
}

function moduleRow(unit: PanelUnit, usable: CapabilityMap[string] | boolean | undefined): PanelRow {
  return {
    id: unit.id,
    titleKey: unit.titleKey,
    plugin: false,
    hasCard: unit.hasCard,
    shown: unit.shown,
    usable: usableOf(usable),
    source: unit.source,
  };
}

function pluginRow(plugin: PanelPluginUnit): PanelRow {
  return {
    id: plugin.id,
    title: plugin.title,
    plugin: true,
    shown: plugin.shown,
    source: plugin.source,
  };
}

export function selectPanelRows(
  units: readonly PanelUnit[],
  plugins: readonly PanelPluginUnit[],
  usable: SelectableUsable,
): PanelRow[] {
  const listed = new Set(plugins.map((plugin) => plugin.id));
  return [
    ...units
      .filter((unit) => !listed.has(unit.id))
      .map((unit) => moduleRow(unit, usableValueOf(usable, unit.id))),
    ...plugins.map(pluginRow),
  ];
}

export function selectBoardModules(
  units: readonly SelectableUnit[] | null,
  byId: (id: string) => BoardModule | undefined,
  usable: SelectableUsable,
): BoardModule[] {
  if (units === null) return [];
  return units
    .filter((unit) => unit.shown && usableOf(usableValueOf(usable, unit.id)))
    .map((unit) => byId(unit.id))
    .filter((module): module is BoardModule => module !== undefined);
}

export function aggregateSummaries(
  summaries: readonly ModuleSummary[],
): { readonly refreshing: boolean; readonly at: number | null } {
  const refreshing = summaries.some((item) => item.refreshing);
  const times = summaries.map((item) => item.at).filter((value): value is number => value !== null);
  return { refreshing, at: times.length === 0 ? null : Math.max(...times) };
}
