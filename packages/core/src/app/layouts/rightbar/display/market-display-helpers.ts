import type { PanelHint } from '../../panel-hint';
import type { ActivityEntry } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { MarketProgress, TerminalState } from '../market-rows/market-display-types';
import type { MarketRow } from '../market-rows/market-row-types';
import { targetIdOfId, targetIdOfRow } from '../market-state/market-target';

function unusableRow(row: MarketRow): boolean {
  const problem = row.problem;
  return (
    row.level === 'unusable' ||
    row.state === 'unusable' ||
    row.state === 'unsupported' ||
    row.state === 'broken' ||
    row.state === 'blocked' ||
    row.broken === true ||
    (problem !== undefined && problem.kind !== 'self-update')
  );
}

export function badgeOfRows(
  rows: readonly MarketRow[],
  terminal: ReadonlyMap<string, TerminalState>,
  progress: ReadonlyMap<string, MarketProgress>,
): PanelHint | null {
  const idle = rows.filter((row) => !progress.has(targetIdOfId(row.id)));
  const unfixable = idle.filter((row) => unusableRow(row) && row.updateFix !== true);
  if (unfixable.some((row) => row.workbench === true)) {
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
      (row) =>
        terminal.get(targetIdOfId(row.id)) === 'restart-required' ||
        (row.workbench === true && row.state === 'pending-restart'),
      'panels.market.pendingRestart',
    ) ??
    warning((row) => row.stateKey === 'panels.market.pluginVersionMismatch', 'panels.market.needsReinstall') ??
    warning(
      (row) =>
        row.state === 'older-on-disk' ||
        row.noticeKey === 'panels.market.notice.needsWorkbench' ||
        row.noticeKey === 'panels.market.notice.needsWorkbenchVersion',
      'panels.market.workbenchNeedsUpdate',
    ) ??
    warning((row) => unusableRow(row) && row.updateFix === true, 'panels.market.needUpdate') ??
    warning((row) => row.followUp !== undefined || row.state === 'pending-followup', 'panels.market.pendingFollowUp') ??
    warning(
      (row) =>
        (row.state === 'unchecked' || row.state === 'unknown') &&
        terminal.get(targetIdOfId(row.id)) === 'unconfirmed',
      'panels.market.unchecked',
    ) ??
    warning(
      (row) =>
        row.state === 'outdated' ||
        row.stateKey === 'panels.market.moduleOutdated' ||
        (row.state === 'installed' && row.updateFix === true),
      'panels.market.hasNew',
    )
  );
}

export function aliasSpecProgress(
  progress: Map<string, MarketProgress>,
  rows: readonly MarketRow[],
): void {
  for (const [target, entry] of progress) {
    if (!target.startsWith('spec:')) continue;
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
