import type { MarketNameMap } from './market-names';
import { finalizeRow } from './market-row-projection';
import type { MarketRow, MarketRowAction } from './market-rows';
import { actionSpecOf } from '../market-state/market-action-spec';

export interface HeldRow {
  readonly id: string;
  readonly row: MarketRow;
}

export interface Pending {
  readonly id: string;
  readonly action: MarketRowAction;
  readonly titleKey?: string | undefined;
  readonly label?: string | undefined;
  readonly pkg?: string | undefined;
  readonly version?: string | undefined;
  readonly latest?: string | undefined;
  readonly since?: number | undefined;
  readonly row?: MarketRow | undefined;
  readonly until?: string | undefined;
  readonly readBack?: boolean | undefined;
  readonly targets?: readonly string[] | undefined;
  readonly batch?: number | undefined;
  readonly toastKey?: string | undefined;
  readonly requestId?: string | undefined;
  readonly requestIds?: readonly string[] | undefined;
}

export function holdOf(pending: Pending | null, application: string | undefined): HeldRow | undefined {
  if (pending === null || pending.row === undefined) return undefined;
  if (application !== 'applied') return undefined;
  return { id: pending.id, row: pending.row };
}

export function heldIdOf(pending: Pending | null, held: HeldRow | undefined): string | null {
  return pending?.id ?? held?.id ?? null;
}

export function pinnedRowOf(
  pending: Pending | null,
  held: HeldRow | undefined,
): MarketRow | undefined {
  return pending?.row ?? held?.row;
}

export function withPinnedRow(
  rows: readonly MarketRow[],
  pinned: MarketRow | undefined,
): MarketRow[] {
  if (pinned === undefined) return [...rows];
  if (!rows.some((row) => row.id === pinned.id)) return [...rows, pinned];
  return rows.map((row) => (row.id === pinned.id ? pinned : row));
}

export function removingIdOf(
  pending: Pending | null,
  failed: { readonly id: string } | null,
): string | null {
  if (pending === null || !actionSpecOf(pending.action).removalPlaceholder) return null;
  return failed?.id === pending.id ? null : pending.id;
}

export function pendingRowOf(input: {
  readonly pending: Pending | null;
  readonly removing: string | null;
  readonly rows: readonly MarketRow[];
  readonly names: MarketNameMap;
}): MarketRow | undefined {
  const { pending, removing } = input;
  if (removing === null || pending === null) return undefined;
  if (input.rows.some((row) => row.id === removing)) return undefined;
  const name = pending.label ?? input.names.get(removing);
  return finalizeRow({
    id: removing,
    kind: 'module',
    titleKey: pending.titleKey ?? removing,
    ...(name === undefined ? {} : { label: name }),
    state: 'installed',
    ...(pending.pkg === undefined ? {} : { pkg: pending.pkg }),
    ...(pending.version === undefined ? {} : { version: { installed: pending.version } }),
    canInstall: false,
    canUpdate: false,
    canUninstall: true,
    updateFix: false,
    updateDependency: false,
    askAgent: false,
    installDeps: false,
    removeViaBundle: false,
    broken: false,
  });
}
