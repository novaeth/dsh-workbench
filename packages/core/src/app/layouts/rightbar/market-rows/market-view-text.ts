import { useCallback, useEffect, useState } from 'react';

import type { Translate } from '@dsh-workbench/shared';
import { namesOf, type MarketNameMap, type NameSource, type TitleResolve } from './market-names';
import { marketRowTitle } from './market-rows';
import type { MarketRow, MarketRowAction } from './market-rows';
import type { HeldRow, Pending } from './market-pending-rows';
import {
  MARKET_ACTION_SPECS,
  progressKeyOf as specProgressKeyOf,
  verbOf,
} from '../market-state/market-action-spec';
import { hostLabel } from '../../host-requirement';

export {
  actionLabelKey,
  depsOnlyInstall,
  toastKeyOf as toastKeyOfAction,
  verbOfAction,
} from '../market-state/market-action-spec';

const MARKET_ROW_ACTIONS = Object.keys(MARKET_ACTION_SPECS) as MarketRowAction[];

export const ACTION_LABEL_KEY: Readonly<Record<MarketRowAction, string>> = Object.fromEntries(
  MARKET_ROW_ACTIONS.map((action) => [action, MARKET_ACTION_SPECS[action].copy.labelKey]),
) as Readonly<Record<MarketRowAction, string>>;

export const PROGRESS_KEY: Readonly<Record<MarketRowAction, string>> = Object.fromEntries(
  MARKET_ROW_ACTIONS.map((action) => [action, MARKET_ACTION_SPECS[action].copy.progressKey]),
) as Readonly<Record<MarketRowAction, string>>;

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

export function progressKeyOf(row: MarketRow | undefined, action: MarketRowAction): string {
  return specProgressKeyOf(row, action) ?? PROGRESS_KEY[action];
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

const UPDATE_COPY: readonly string[] = ['panels.market.update', 'panels.market.updateDeps'];

export const UPDATE_ACTIONS: readonly MarketRowAction[] = MARKET_ROW_ACTIONS.filter((action) =>
  UPDATE_COPY.includes(ACTION_LABEL_KEY[action]),
);

export function approveKeyOf(action: MarketRowAction | undefined): string {
  return action === 'install' ? 'panels.market.approve.install' : 'panels.market.approve.update';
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
