import type { Translate } from '@dsh-workbench/shared';
import type { ProgressAction, ProgressReport } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { MarketProgress } from './market-display';
import { MARKET_PROGRESS_KEY } from './market-actions';

export function progressLabelOf(t: Translate, progress: MarketProgress): string {
  if (progress.phase === 'confirming' || progress.phase === 'awaiting-landing') {
    return t(MARKET_PROGRESS_KEY[progress.kind]);
  }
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

export function progressStepText(t: Translate, step: ProgressReport | undefined): string | null {
  if (step === undefined) return null;
  const actionKey = step.action === undefined ? null : ACTION_KEYS[step.action];
  const stageKey = step.stage === undefined ? null : STAGE_KEYS[step.stage];
  const label = actionKey === null ? (stageKey === null ? null : t(stageKey)) : t(actionKey);
  if (step.total <= 1) return joined([label]);
  const current = Math.min(step.done + 1, step.total);
  const count = t('panels.market.stepCount', { done: String(current), total: String(step.total) });
  return joined([count, label]);
}

export function progressAttemptText(t: Translate, progress: MarketProgress): string | null {
  if (progress.attempts === undefined || progress.attempts <= 0) return null;
  if (progress.phase !== 'awaiting-landing' && progress.phase !== 'confirming') return null;
  return t('panels.market.confirmAttempt', { n: String(progress.attempts) });
}
