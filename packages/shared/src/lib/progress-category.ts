import type { ProgressCategory } from '../contract/protocol/progress-category.js';
import type { ProgressAction, ProgressStage } from '../contract/protocol/market-activity.js';

export interface ProgressCategoryStep {
  readonly category?: ProgressCategory | undefined;
  readonly stage?: ProgressStage | undefined;
  readonly action?: ProgressAction | undefined;
}

export function progressCategoryOf(step: ProgressCategoryStep, missing: 'prepare'): ProgressCategory;
export function progressCategoryOf(step: ProgressCategoryStep, missing?: 'undefined'): ProgressCategory | undefined;
export function progressCategoryOf(
  step: ProgressCategoryStep,
  missing: 'prepare' | 'undefined' = 'undefined',
): ProgressCategory | undefined {
  if (step.category !== undefined) return step.category;
  if (step.action === 'install-deps' || step.action === 'sync-deps') return 'install';
  if (step.action === 'install-plugin' || step.action === 'remove-plugin') return 'finish';
  if (step.stage === 'link' || step.action === 'link' || step.action === 'copy') return 'wire';
  if (step.stage === 'landing' || step.stage === 'settle' || step.stage === 'remove') return 'finish';
  return missing === 'prepare' ? 'prepare' : undefined;
}
