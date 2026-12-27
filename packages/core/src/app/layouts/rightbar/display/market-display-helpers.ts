import type { PanelHint } from '../../panel-hint';
import type { ActivityEntry } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { MarketProgress, TerminalState } from '../market-rows/market-display-types';
import type { MarketRow } from '../market-rows/market-row-types';
import { targetIdOfId, targetIdOfRow, targetKindOf } from '../market-state/market-target';

function hasSignal(row: MarketRow, signal: MarketRow['signals'][number]): boolean {
  return row.signals.includes(signal);
}

export function badgeOfRows(
  rows: readonly MarketRow[],
  terminal: ReadonlyMap<string, TerminalState>,
  progress: ReadonlyMap<string, MarketProgress>,
): PanelHint | null {
  const idle = rows.filter((row) => !progress.has(targetIdOfId(row.id)));
  const unfixable = idle.filter((row) => hasSignal(row, 'unusable') && !hasSignal(row, 'fixable'));
  if (unfixable.some((row) => row.kind === 'workbench')) {
    return { labelKey: 'panels.market.workbenchProblem', tone: 'danger' };
  }
  if (unfixable.length > 0) {
    return unfixable.length > 1
      ? {
          labelKey: 'panels.market.hasProblemCount',
          tone: 'danger',
          params: { count: unfixable.length },
        }
      : { labelKey: 'panels.market.hasProblem', tone: 'danger' };
  }
  const warning = (
    test: (row: MarketRow) => boolean,
    labelKey: string,
  ): PanelHint | null => (idle.some(test) ? { labelKey, tone: 'warning' } : null);
  return (
    warning(
      (row) => terminal.get(targetIdOfId(row.id)) === 'restart-required' || hasSignal(row, 'pending-restart'),
      'panels.market.pendingRestart',
    ) ??
    warning((row) => hasSignal(row, 'needs-reinstall'), 'panels.market.needsReinstall') ??
    warning((row) => hasSignal(row, 'needs-workbench-update'), 'panels.market.workbenchNeedsUpdate') ??
    warning((row) => hasSignal(row, 'unusable') && hasSignal(row, 'fixable'), 'panels.market.needUpdate') ??
    warning((row) => hasSignal(row, 'pending-follow-up'), 'panels.market.pendingFollowUp') ??
    warning(
      (row) => hasSignal(row, 'unchecked') && terminal.get(targetIdOfId(row.id)) === 'unconfirmed',
      'panels.market.unchecked',
    ) ??
    warning((row) => hasSignal(row, 'has-new'), 'panels.market.hasNew')
  );
}

export function aliasSpecProgress(
  progress: Map<string, MarketProgress>,
  rows: readonly MarketRow[],
): void {
  for (const [target, entry] of progress) {
    if (targetKindOf(target) !== 'spec') continue;
    for (const row of rows) {
      const id = targetIdOfRow(row);
      if (row.pkg !== undefined && target.includes(row.pkg) && !progress.has(id)) progress.set(id, entry);
    }
  }
}

export function progressStepOf(entry: ActivityEntry): MarketProgress['step'] {
  const step = entry.progress;
  if (step === undefined) return undefined;
  if (entry.status !== 'awaiting-landing') return step;
  return { ...step, done: step.total, total: step.total, stage: 'landing' };
}
