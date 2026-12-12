import type { Translate } from '@dsh-workbench/shared';
import type { ProgressReport } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { MarketProgress } from './market-display';
import { MARKET_PROGRESS_KEY } from './market-actions';

export function progressLabelOf(t: Translate, progress: MarketProgress): string {
  if (progress.phase === 'confirming' || progress.phase === 'awaiting-landing') {
    return t('panels.market.confirmingRestart');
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

export function progressStepText(t: Translate, step: ProgressReport | undefined): string | null {
  if (step === undefined) return null;
  const stage = step.stage === undefined ? null : STAGE_KEYS[step.stage];
  const label = stage === null ? null : t(stage);
  if (step.total <= 1) return label;
  const count = `${String(step.done)}/${String(step.total)}`;
  return label === null ? count : `${count} · ${label}`;
}

export function progressAttemptText(t: Translate, progress: MarketProgress): string | null {
  if (progress.attempts === undefined || progress.attempts <= 0) return null;
  if (progress.phase !== 'awaiting-landing' && progress.phase !== 'confirming') return null;
  return t('panels.market.confirmAttempt', { n: String(progress.attempts) });
}
