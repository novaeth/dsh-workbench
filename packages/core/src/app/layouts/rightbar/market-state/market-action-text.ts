import type { Translate } from '@dsh-workbench/shared';
import type { ActivityKind } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { specNameOf } from '../../market/add/add-module-text';
import type { MarketActionSeed } from './market-action-adoption';
import type { MarketAddTaskSeed, MarketAddTaskTexts } from '../market-detail/market-add-task-types';
import { toastTextOf } from '../market-rows/market-view-text';

function actionLabelOfTarget(target: string): string {
  if (target.startsWith('spec:')) {
    return specNameOf(target.slice('spec:'.length)) ?? target;
  }
  if (target.startsWith('unit:')) return target.slice('unit:'.length);
  if (target.startsWith('plugin:')) return target.slice('plugin:'.length);
  if (target.startsWith('shared:')) return target.slice('shared:'.length);
  return target;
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

function toastKeyOfKind(kind: ActivityKind, target: string): string | undefined {
  if (kind === 'installing') return 'panels.market.toastInstalled';
  if (kind === 'installing-deps') return 'panels.market.toastDepsInstalled';
  if (kind === 'updating') {
    return target === 'workbench:self'
      ? 'panels.market.toastWorkbenchUpdated'
      : 'panels.market.toastUpdated';
  }
  if (kind === 'updating-deps') return 'panels.market.toastDepsUpdated';
  if (kind === 'removing') return 'panels.market.toastUninstalled';
  return undefined;
}

export function addTaskTextsOf(seed: MarketAddTaskSeed, t: Translate): MarketAddTaskTexts {
  const name = seed.name;
  if (name === undefined) {
    return {
      done: t('panels.market.add.taskDoneToastNoName'),
      failed: t('panels.market.add.taskFailedToastNoName'),
      viewDone: t('panels.market.toastModuleInstalled'),
    };
  }
  return {
    done: t('panels.market.add.taskDoneToast', { name }),
    failed: t('panels.market.add.taskFailedToast', { name }),
    viewDone: t('panels.market.toastModuleInstalled'),
  };
}
