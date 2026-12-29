import type { Translate } from '@dsh-workbench/shared';
import { specNameOf } from '../../market/add/add-module-text';
import type { MarketActionSeed } from './market-action-adoption';
import type { MarketAddTaskSeed, MarketAddTaskTexts } from '../market-detail/market-add-task-types';
import { toastTextOf } from '../market-rows/market-view-text';
import { toastKeyOfKind } from './market-action-spec';
import { targetBodyOf, targetKindOf } from './market-target';

function actionLabelOfTarget(target: string): string {
  const kind = targetKindOf(target);
  if (kind === 'spec') return specNameOf(targetBodyOf(target)) ?? target;
  if (kind === 'workbench') return target;
  return targetBodyOf(target);
}

export function actionToastOf(seed: MarketActionSeed, t: Translate): string | undefined {
  return toastTextOf(
    seed.action,
    seed.label ?? actionLabelOfTarget(seed.target),
    t,
    undefined,
    toastKeyOfKind(seed.kind, seed.target),
  );
}

export function addTaskTextsOf(
  seed: MarketAddTaskSeed | { readonly name?: string | undefined },
  t: Translate,
): MarketAddTaskTexts {
  const name = seed.name;
  if (name === undefined) {
    return {
      done: t('panels.market.add.taskDoneToastNoName'),
      failed: t('panels.market.add.taskFailedToastNoName'),
      viewDone: t('panels.market.toastModuleInstalled'),
      partial: t('panels.market.add.taskPartialToastNoName'),
      viewPartial: t('panels.market.toastModulePartial'),
    };
  }
  return {
    done: t('panels.market.add.taskDoneToast', { name }),
    failed: t('panels.market.add.taskFailedToast', { name }),
    viewDone: t('panels.market.toastModuleInstalled'),
    partial: t('panels.market.add.taskPartialToast', { name }),
    viewPartial: t('panels.market.toastModulePartial'),
  };
}
