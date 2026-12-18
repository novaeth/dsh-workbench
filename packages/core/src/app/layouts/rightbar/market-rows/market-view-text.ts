import { useCallback, useEffect, useState } from 'react';

import type { Translate } from '@dsh-workbench/shared';
import { namesOf, type MarketNameMap, type NameSource, type TitleResolve } from './market-names';
import { marketRowTitle } from './market-rows';
import type { MarketRow, MarketRowAction } from './market-rows';
import { verbOf } from '../market-state/market-actions';
import { hostLabel } from '../../host-requirement';
import type { MarketActionVerb } from '@dsh-workbench/shared/contract/protocol/market-activity';

export const ACTION_COPY: Readonly<Record<MarketActionVerb, string>> = {
  install: 'panels.market.install',
  'install-deps': 'panels.market.installDeps',
  update: 'panels.market.update',
  'update-version': 'panels.market.update',
  'update-deps': 'panels.market.updateDeps',
  reinstall: 'panels.market.reinstall',
  remove: 'panels.market.uninstall',
  'update-workbench': 'panels.market.update',
  'migrate-workbench': 'panels.market.migrateAction',
  'dismiss-followup': 'panels.market.dismissFollowUp',
};

const MARKET_ROW_ACTIONS = [
  'install',
  'update',
  'update-bundle',
  'install-version',
  'remove-bundle',
  'uninstall',
  'update-dependency',
  'update-plugin',
  'uninstall-plugin',
  'update-workbench',
  'migrate-workbench',
  'dismiss-followup',
  'ask-agent',
] as const satisfies readonly MarketRowAction[];

export const ACTION_LABEL_KEY: Readonly<Record<MarketRowAction, string>> = Object.fromEntries(
  MARKET_ROW_ACTIONS.map((action) => [
    action,
    action === 'ask-agent' ? 'askAgent.copy' : ACTION_COPY[verbOf(action)],
  ]),
) as Readonly<Record<MarketRowAction, string>>;

const PROGRESS_OF_LABEL: Readonly<Record<string, string>> = {
  'panels.market.install': 'panels.market.installing',
  'panels.market.installDeps': 'panels.market.installingDeps',
  'panels.market.update': 'panels.market.updating',
  'panels.market.updateDeps': 'panels.market.updatingDeps',
  'panels.market.uninstall': 'panels.market.uninstalling',
  'panels.market.migrateAction': 'panels.market.migrating',
  'panels.market.dismissFollowUp': 'panels.market.dismissing',
};

export const PROGRESS_KEY: Readonly<Record<MarketRowAction, string>> = (() => {
  const out: Record<string, string> = {};
  for (const action of Object.keys(ACTION_LABEL_KEY) as MarketRowAction[]) {
    out[action] = PROGRESS_OF_LABEL[ACTION_LABEL_KEY[action]] ?? 'panels.market.working';
  }
  return out as Readonly<Record<MarketRowAction, string>>;
})();

export function depsOnlyInstall(row: MarketRow | undefined, action: MarketRowAction): boolean {
  if (action !== 'install' || row === undefined) return false;
  if (row.stateKey === 'panels.market.removed') return false;
  return row.local === true || row.version?.installed !== undefined;
}

const TOAST_OF_LABEL: Readonly<Record<string, string>> = {
  'panels.market.install': 'panels.market.toastInstalled',
  'panels.market.installDeps': 'panels.market.toastDepsInstalled',
  'panels.market.update': 'panels.market.toastUpdated',
  'panels.market.updateDeps': 'panels.market.toastDepsUpdated',
  'panels.market.reinstall': 'panels.market.toastReinstalled',
  'panels.market.uninstall': 'panels.market.toastUninstalled',
  'panels.market.updateWorkbench': 'panels.market.toastWorkbenchUpdated',
};

export function toastKeyOfAction(row: MarketRow | undefined, action: MarketRowAction): string | undefined {
  if (action === 'update-workbench') return 'panels.market.toastWorkbenchUpdated';
  return TOAST_OF_LABEL[actionLabelKey(row, action)];
}

export function toastTextOf(
  action: MarketRowAction,
  label: string | undefined,
  t: Translate,
  batch?: number,
  toastKey?: string,
): string | undefined {
  if (batch !== undefined) return t('panels.market.batchUpdated', { total: String(batch) });
  const name = label ?? '';
  if (toastKey !== undefined) return t(toastKey, { name, host: hostLabel() });
  const verb = verbOf(action);
  if (verb === 'remove') return t('panels.market.toastUninstalled', { name });
  if (verb === 'update-workbench') return t('panels.market.toastWorkbenchUpdated', { host: hostLabel() });
  if (verb === 'install') return t('panels.market.toastInstalled', { name });
  if (verb === 'update-deps') return t('panels.market.toastDepsUpdated', { name });
  if (verb === 'update' || verb === 'update-version') return t('panels.market.toastUpdated', { name });
  return undefined;
}

export function actionLabelKey(row: MarketRow | undefined, action: MarketRowAction): string {
  if (
    action === 'install-version' &&
    (row?.problem?.kind === 'drift' ||
      row?.stateKey === 'panels.market.pluginVersionMismatch' ||
      row?.state === 'broken' ||
      row?.state === 'unusable')
  ) {
    return 'panels.market.reinstall';
  }
  if (action === 'update' && row?.staleDeps !== undefined && row.moduleUpdate === undefined) {
    return 'panels.market.updateDeps';
  }
  if (depsOnlyInstall(row, action)) return 'panels.market.installDeps';
  return ACTION_LABEL_KEY[action];
}

export function verbOfAction(row: MarketRow | undefined, action: MarketRowAction): MarketActionVerb {
  return actionLabelKey(row, action) === 'panels.market.installDeps' ? 'install-deps' : verbOf(action);
}

export function copyAgentPromptOf(t: Translate, row: MarketRow): string {
  const commands = row.missingCommands ?? [];
  const why =
    commands.length === 0
      ? t('panels.market.whyNotLoaded')
      : t('panels.market.whyMissingCommand', {
          commands: commands.join(t('panels.market.listSeparator')),
        });
  return t('panels.market.copyAgentPrompt', { name: marketRowTitle(row, t), why });
}

export function progressKeyOf(row: MarketRow | undefined, action: MarketRowAction): string {
  if (action === 'update' && row?.staleDeps !== undefined && row.moduleUpdate === undefined) {
    return 'panels.market.updatingDeps';
  }
  return PROGRESS_OF_LABEL[actionLabelKey(row, action)] ?? PROGRESS_KEY[action];
}

const UPDATE_COPY: readonly string[] = ['panels.market.update', 'panels.market.updateDeps'];

export const UPDATE_ACTIONS: readonly MarketRowAction[] = (
  Object.keys(ACTION_LABEL_KEY) as MarketRowAction[]
).filter((action) => UPDATE_COPY.includes(ACTION_LABEL_KEY[action]));

export function approveKeyOf(action: MarketRowAction | undefined): string {
  return action === 'install' ? 'panels.market.approve.install' : 'panels.market.approve.update';
}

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

export function marketFootVisible(
  shown: readonly MarketRow[],
  installed: readonly MarketRow[],
): boolean {
  return shown.length > 0 || installed.length > 0;
}

export function marketRowMap(
  shown: readonly MarketRow[],
  self: MarketRow | undefined,
  installed: readonly MarketRow[],
  plugins: readonly MarketRow[],
): ReadonlyMap<string, MarketRow> {
  return new Map(
    [...shown, ...(self === undefined ? [] : [self]), ...installed, ...plugins].map(
      (row) => [row.id, row] as const,
    ),
  );
}

export function marketNamesOf(
  t: Translate,
  modules: readonly NameSource[],
  titleOf: TitleResolve,
): MarketNameMap {
  return namesOf(t, modules, titleOf);
}

export interface HeldRowControl {
  readonly held: HeldRow | undefined;
  hold(next: HeldRow | undefined): void;
}

export function useHeldRow(
  pending: Pending | null,
  backInRoster: (id: string) => boolean,
): HeldRowControl {
  const [held, setHeld] = useState<HeldRow | undefined>(undefined);
  const hold = useCallback((next: HeldRow | undefined): void => {
    setHeld(next);
  }, []);
  const back = held === undefined ? false : backInRoster(held.id);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 名册已回来就放掉按住的行：这是外部事实触发的一次性复位，不是可推导状态
    if (held !== undefined && back) setHeld(undefined);
  }, [held, back]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 新动作进来就把上一次按住的行作废：两条状态之间的一次性复位，没有可推导的出口（pending 是每次新建的对象，任何推进都该算新的一次）
    if (pending !== null) setHeld(undefined);
  }, [pending]);
  return { held, hold };
}

const MODULE_REMOVALS: ReadonlySet<MarketRowAction> = new Set<MarketRowAction>([
  'remove-bundle',
  'uninstall',
]);

export function removingIdOf(
  pending: Pending | null,
  failed: { readonly id: string } | null,
): string | null {
  if (pending === null || !MODULE_REMOVALS.has(pending.action)) return null;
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
  return {
    id: removing,
    titleKey: pending.titleKey ?? removing,
    ...(name === undefined ? {} : { label: name }),
    state: 'installed',
    canInstall: false,
    canUpdate: false,
    canUninstall: true,
    ...(pending.pkg === undefined ? {} : { pkg: pending.pkg }),
    ...(pending.version === undefined ? {} : { version: { installed: pending.version } }),
  };
}

