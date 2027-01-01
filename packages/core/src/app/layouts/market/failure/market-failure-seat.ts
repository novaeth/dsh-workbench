import type { Translate } from '@dsh-workbench/shared';
import { isWorkbenchTarget } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { MarketDisplayState, MarketReadProblem } from '../market-rows/market-display';
import type { MarketFailure, MarketRow, MarketRowAction } from '../market-rows/market-row-types';
import type { FailureCardExtras, FailureCardModel } from './failure-card-text';
import { failureCardOf, failureCodeTitleOf } from './failure-card-text';
import { failureFactOf } from './market-failure-action';
import { failureForId } from './market-failure-pick';
import {
  problemActionOf,
  problemCardOf,
  rowProblemCardOf,
  selfUpdateFailureCardOf,
} from './market-problem-card';

export interface MarketApproval {
  readonly action: MarketRowAction;
  readonly approvedBuilds: readonly string[];
}

export function marketApprovalOf(failure: MarketFailure | null): MarketApproval | null {
  if (failure === null || failure.action === undefined) return null;
  const builds = failure.pendingBuilds ?? [];
  if (builds.length === 0) return null;
  return { action: failure.action, approvedBuilds: builds };
}

export type MarketSeatRetry =
  | { readonly kind: 'on-retry'; readonly run: () => void }
  | { readonly kind: 'action'; readonly action: MarketRowAction }
  | { readonly kind: 'recheck' };

export interface MarketFailureSeat {
  readonly kind: 'failure';
  readonly failure: MarketFailure;
  readonly approval: MarketApproval | null;
  readonly model: FailureCardModel;
  readonly extras?: FailureCardExtras | undefined;
  readonly retry: MarketSeatRetry;
  readonly rechecking: boolean;
}

export interface MarketProblemSeat {
  readonly kind: 'problem';
  readonly model: FailureCardModel & FailureCardExtras;
  readonly action?: MarketRowAction | undefined;
  readonly retry: MarketSeatRetry;
  readonly rechecking: boolean;
}

export type MarketRowSeat = { readonly kind: 'none' } | MarketFailureSeat | MarketProblemSeat;

function failureRetryOf(failure: MarketFailure): MarketSeatRetry {
  if (failure.onRetry !== undefined) return { kind: 'on-retry', run: failure.onRetry };
  if (failure.retry !== undefined) return { kind: 'action', action: failure.retry };
  return { kind: 'recheck' };
}

export function marketFailureSeatOf(input: {
  readonly t: Translate;
  readonly failure: MarketFailure;
  readonly rechecking?: boolean | undefined;
}): MarketFailureSeat {
  const { t, failure } = input;
  const selfUpdate =
    isWorkbenchTarget(failure.id) &&
    (failure.failure === undefined || failure.code === 'write-failed');
  const selfUpdateExtras: FailureCardExtras = {
    actionLabel: t('panels.market.retry'),
    outputLabel: t('panels.market.problem.outputShow'),
    hideOutputLabel: t('panels.market.problem.outputHide'),
    actionFirst: true,
  };
  const model =
    failure.card ??
    (selfUpdate
      ? selfUpdateFailureCardOf(t, failure.detail || failure.message)
      : failure.failure === undefined
        ? undefined
        : failureCardOf(failure.failure, t));
  const extras = failure.card ?? (selfUpdate ? selfUpdateExtras : undefined);
  const rechecking = input.rechecking === true;
  if (model !== undefined) {
    return {
      kind: 'failure',
      failure,
      approval: marketApprovalOf(failure),
      model,
      ...(extras === undefined ? {} : { extras }),
      retry: failureRetryOf(failure),
      rechecking,
    };
  }
  return {
    kind: 'failure',
    failure,
    approval: marketApprovalOf(failure),
    model: {
      title: failureCodeTitleOf(failure.code, t) ?? t('panels.market.failure.operation'),
      fact: failureFactOf(failure, t),
      command: failure.command ?? '',
      output: failure.detail ?? '',
      exitCode: failure.exitCode ?? null,
      fixLabel: '',
      fix: '',
    },
    extras: {
      hideRetry: true,
      outputLabel: t('panels.market.failure.showOutput'),
      hideOutputLabel: t('panels.market.failure.hideOutput'),
    },
    retry: failureRetryOf(failure),
    rechecking,
  };
}

export function marketRowSeatOf(input: {
  readonly t: Translate;
  readonly row: MarketRow;
  readonly failure: MarketFailure | null;
  readonly rechecking?: boolean | undefined;
}): MarketRowSeat {
  const rechecking = input.rechecking === true;
  if (input.failure !== null) {
    return marketFailureSeatOf({ t: input.t, failure: input.failure, rechecking });
  }
  if (input.row.problem === undefined) return { kind: 'none' };
  const model = rowProblemCardOf(input.t, input.row);
  if (model === undefined) return { kind: 'none' };
  const action = problemActionOf(input.row);
  const retry: MarketSeatRetry = action === undefined ? { kind: 'recheck' } : { kind: 'action', action };
  return {
    kind: 'problem',
    model,
    ...(action === undefined ? {} : { action }),
    retry,
    rechecking,
  };
}

export function marketRetryRunOf(
  retry: MarketSeatRetry,
  handlers: {
    readonly onRecheck: () => void;
    readonly onAct?: ((action: MarketRowAction) => void) | undefined;
  },
): () => void {
  if (retry.kind === 'on-retry') return retry.run;
  if (retry.kind === 'action' && handlers.onAct !== undefined) {
    const onAct = handlers.onAct;
    const action = retry.action;
    return () => onAct(action);
  }
  return handlers.onRecheck;
}

export interface MarketSceneCard {
  readonly model: FailureCardModel & FailureCardExtras;
  readonly retry: MarketSeatRetry;
  readonly rechecking: boolean;
}

export type MarketSceneCardSeat =
  | { readonly kind: 'none' }
  | ({ readonly kind: 'card' } & MarketSceneCard);

export interface MarketSceneCards {
  readonly selfFailure: MarketFailure | null;
  readonly selfRechecking: boolean;
  readonly selfCard: MarketSceneCardSeat;
  readonly list: MarketSceneCardSeat;
  readonly plugins: MarketSceneCardSeat;
  readonly capability: MarketSceneCardSeat;
}

export interface MarketSceneCardsInput {
  readonly t: Translate;
  readonly display?: MarketDisplayState | undefined;
  readonly failed: MarketFailure | null;
  readonly self?: MarketRow | undefined;
  readonly noticeCard?: (FailureCardModel & FailureCardExtras) | undefined;
  readonly onSnapshotRetry?: (() => void) | undefined;
  readonly snapshotRetrying?: boolean | undefined;
  readonly rechecking: boolean;
}

function problemSeatOf(
  t: Translate,
  problem: MarketReadProblem | null | undefined,
  rechecking: boolean,
): MarketSceneCardSeat {
  if (problem === null || problem === undefined) return { kind: 'none' };
  return {
    kind: 'card',
    model: problemCardOf(t, problem),
    retry: { kind: 'recheck' },
    rechecking,
  };
}

export function marketSceneCardsOf(input: MarketSceneCardsInput): MarketSceneCards {
  const { t, display, failed, self, noticeCard, onSnapshotRetry, rechecking } = input;
  const snapshotRetrying = input.snapshotRetrying === true;
  const selfFailure: MarketFailure | null =
    noticeCard === undefined || onSnapshotRetry === undefined || self === undefined
      ? null
      : { id: self.id, message: '', card: noticeCard, onRetry: onSnapshotRetry };
  const selfRowFailure =
    selfFailure !== null && self !== undefined && failureForId(display, failed, self.id) === null
      ? selfFailure
      : null;
  const selfCard: MarketSceneCardSeat =
    self === undefined && noticeCard !== undefined && onSnapshotRetry !== undefined
      ? {
          kind: 'card',
          model: noticeCard,
          retry: { kind: 'on-retry', run: onSnapshotRetry },
          rechecking: snapshotRetrying,
        }
      : { kind: 'none' };
  const problems = display?.problems;
  return {
    selfFailure: selfRowFailure,
    selfRechecking: selfRowFailure === null ? rechecking : snapshotRetrying,
    selfCard,
    list: problemSeatOf(t, problems?.list, rechecking),
    plugins: problemSeatOf(t, problems?.plugins, rechecking),
    capability: problemSeatOf(t, problems?.capability, rechecking),
  };
}
