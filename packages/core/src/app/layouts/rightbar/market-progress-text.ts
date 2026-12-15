import type { Translate } from '@dsh-workbench/shared';
import type { SelfUpdateProgress } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type {
  ActivityKind,
  ProgressAction,
  ProgressCategory,
  ProgressReport,
} from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { MarketProgress } from './market-display';
import { MARKET_PROGRESS_KEY } from './market-actions';

export function progressLabelOf(t: Translate, progress: MarketProgress): string {
  if (progress.phase === 'interrupted') return t('panels.market.interrupted');
  return t(MARKET_PROGRESS_KEY[progress.kind]);
}

const STAGE_KEYS: Readonly<Record<NonNullable<ProgressReport['stage']>, string>> = {
  prepare: 'panels.market.stage.prepare',
  download: 'panels.market.stage.download',
  verify: 'panels.market.stage.verify',
  extract: 'panels.market.stage.extract',
  link: 'panels.market.stage.link',
  register: 'panels.market.stage.register',
  execute: 'panels.market.stage.execute',
  check: 'panels.market.stage.check',
  landing: 'panels.market.stage.landing',
  settle: 'panels.market.stage.settle',
  remove: 'panels.market.stage.remove',
};

const ACTION_KEYS: Readonly<Record<ProgressAction, string>> = {
  'install-deps': 'panels.market.action.installDeps',
  'remove-deps': 'panels.market.action.removeDeps',
  'sync-deps': 'panels.market.action.syncDeps',
  'install-plugin': 'panels.market.action.installPlugin',
  'remove-plugin': 'panels.market.action.removePlugin',
  'prepare-dir': 'panels.market.action.prepareDir',
  link: 'panels.market.action.link',
  copy: 'panels.market.action.copy',
  'remove-file': 'panels.market.action.removeFile',
};

function joined(parts: readonly (string | null)[]): string | null {
  const shown = parts.filter((one): one is string => one !== null);
  return shown.length === 0 ? null : shown.join(' · ');
}

function actionLabelOf(t: Translate, step: ProgressReport): string | null {
  const actionKey = step.action === undefined ? null : ACTION_KEYS[step.action];
  const stageKey = step.stage === undefined ? null : STAGE_KEYS[step.stage];
  return step.stage === 'landing'
    ? t('panels.market.step.landing')
    : actionKey === null
      ? stageKey === null
        ? null
        : t(stageKey)
      : t(actionKey);
}

export function progressCategoryOf(step: ProgressReport): ProgressCategory | undefined {
  if (step.category !== undefined) return step.category;
  if (step.action === 'install-deps' || step.action === 'sync-deps') return 'install';
  if (step.action === 'install-plugin' || step.action === 'remove-plugin') return 'finish';
  if (step.stage === 'link' || step.action === 'link' || step.action === 'copy') return 'wire';
  if (step.stage === 'landing' || step.stage === 'settle' || step.stage === 'remove') return 'finish';
  return undefined;
}

export const PROGRESS_CATEGORY_ORDER: readonly ProgressCategory[] = ['prepare', 'install', 'wire', 'finish'];

const CATEGORY_ORDER_BY_KIND: Partial<Record<ActivityKind, readonly ProgressCategory[]>> = {
  removing: ['prepare', 'finish'],
  'installing-deps': ['prepare', 'install'],
  'updating-deps': ['prepare', 'install', 'finish'],
};

export function progressCategoryOrderOf(kind: ActivityKind | undefined): readonly ProgressCategory[] {
  return kind === undefined ? PROGRESS_CATEGORY_ORDER : (CATEGORY_ORDER_BY_KIND[kind] ?? PROGRESS_CATEGORY_ORDER);
}

function operationOf(kind: ActivityKind | undefined): 'installing' | 'removing' | 'updating' {
  if (kind === 'removing') return 'removing';
  if (kind === 'updating' || kind === 'updating-deps') return 'updating';
  return 'installing';
}

export function progressCategoryLabel(
  t: Translate,
  category: ProgressCategory,
  kind?: ActivityKind | undefined,
): string {
  return t(`panels.market.category.${operationOf(kind)}.${category}`);
}

export function progressCategoryText(
  t: Translate,
  step: ProgressReport,
  kind?: ActivityKind | undefined,
): string | null {
  const category = progressCategoryOf(step);
  return category === undefined ? null : progressCategoryLabel(t, category, kind);
}

export function progressCategoryStepText(
  t: Translate,
  step: ProgressReport,
  kind?: ActivityKind | undefined,
): string | null {
  const category = progressCategoryOf(step);
  const label = progressCategoryText(t, step, kind);
  if (category === undefined || label === null) return null;
  const order = progressCategoryOrderOf(kind);
  const at = order.indexOf(category);
  if (at < 0) return null;
  const count = t('panels.market.stepCount', {
    done: String(at + 1),
    total: String(order.length),
  });
  return joined([count, label]);
}

export function progressStepText(t: Translate, step: ProgressReport | undefined): string | null {
  if (step === undefined) return null;
  const label = actionLabelOf(t, step);
  const current = Math.min(step.done + 1, step.total);
  const count = t('panels.market.stepCount', { done: String(current), total: String(step.total) });
  return joined([count, label]);
}

export function progressRowStepText(t: Translate, progress: MarketProgress | undefined): string | null {
  if (progress === undefined) return null;
  const step = progress.step;
  if (step === undefined) return null;
  const kind = progress.kind === 'checking' ? undefined : progress.kind;
  return progressCategoryStepText(t, step, kind) ?? progressStepText(t, step);
}

export function progressAttemptText(t: Translate, progress: MarketProgress): string | null {
  if (progress.attempts === undefined || progress.attempts <= 1) return null;
  if (progress.phase !== 'awaiting-landing' && progress.phase !== 'confirming') return null;
  return t('panels.market.confirmAttempt', { n: String(progress.attempts) });
}

export function selfUpdateStepText(t: Translate, progress: SelfUpdateProgress): string | null {
  const count = t('panels.market.stepCount', {
    done: String(progress.done),
    total: String(progress.total),
  });
  return joined([count, t(`panels.market.selfUpdateStep.${progress.step}`)]);
}
