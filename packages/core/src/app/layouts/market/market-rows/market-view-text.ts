import { useCallback, useEffect, useState } from 'react';

import type { Translate } from '@dsh-workbench/shared';
import { namesOf, type MarketNameMap, type NameSource, type TitleResolve } from './market-names';
import { marketRowTitle } from './market-rows';
import type { MarketRow, MarketRowAction } from './market-rows';
import type { HeldRow, Pending } from './market-pending-rows';
import { toastKeyOf } from '../market-state/market-action-spec';
import { hostLabel } from '../../host-requirement';

export function toastTextOf(
  action: MarketRowAction,
  label: string | undefined,
  t: Translate,
  batch?: number,
  toastKey?: string,
): string | undefined {
  if (batch !== undefined) return t('panels.market.batchUpdated', { total: String(batch) });
  const key = toastKey ?? toastKeyOf(undefined, action);
  if (key === undefined) return undefined;
  const name = label ?? '';
  if (key === 'panels.market.toastWorkbenchUpdated') return t(key, { host: hostLabel() });
  return t(key, { name });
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
