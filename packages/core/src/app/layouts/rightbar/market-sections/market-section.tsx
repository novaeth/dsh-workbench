import { Fragment, createElement as h, useState } from 'react';
import type { ReactNode, Translate } from '@dsh-workbench/shared';
import { Spinner } from '@dsh-workbench/shared';
import {
  Button,
  IconTrashOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives';
import type { MarketFailure, MarketRow, MarketRowAction } from '../market-rows/market-row-types';
import type { MarketProgress, TerminalState } from '../market-rows/market-display';
import {
  marketActions,
  marketRowTitle,
  marketSwitchLocked,
} from '../market-rows/market-rows';
import { MarketLineStatus } from './market-line-status';
import {
  actionLabelKey,
  actionSpecOf,
  depsOnlyInstall,
  isHighlightAction,
  progressKeyOf,
} from '../market-state/market-action-spec';
import {
  progressLabelOf,
  progressRowStepText,
  selfUpdateStepText,
} from '../market-rows/market-progress-text';
import { MarketRiskConfirm } from '../market-detail/market-risk-confirm';
import { MarketDefaultSwitch } from './MarketDefaultSwitch';
import { MarketRowCheck, type MarketRowCheckControl } from './market-row-check';
import { copyAgentPromptOf } from '../market-rows/market-view-text';
import type { Pending } from '../market-rows/market-pending-rows';
import type { MarketActionsView } from './market-view-state';
import { CopyAgentButton } from '../market-detail/market-copy-button';
import { packageIcon, marketRowKind } from '../market-rows/market-row-icon';
import { BuildApproval } from '../failure/BuildApproval';
import { FailureCard } from '../failure/FailureCard';
import {
  marketApprovalOf,
  marketRetryRunOf,
  marketRowSeatOf,
  type MarketFailureSeat,
} from '../failure/market-failure-seat';
import styles from '../../market/market-shared.module.css';
import rightStyles from '../market-rightbar.module.css';


export function MarketRowFailure({
  t,
  seat,
  onRetry,
  onApprove,
}: {
  readonly t: Translate;
  readonly seat: MarketFailureSeat | null;
  readonly onRetry: () => void;
  readonly onApprove?: (() => void) | undefined;
}) {
  if (seat === null) return null;
  if (seat.approval !== null && onApprove !== undefined) {
    return (
      <div className={rightStyles.marketFailureSeat}>
        <BuildApproval
          t={t}
          packages={seat.approval.approvedBuilds}
          action={seat.approval.action}
          onApprove={onApprove}
        />
      </div>
    );
  }
  return (
    <div className={rightStyles.marketFailureSeat}>
      <FailureCard
        t={t}
        model={seat.model}
        extras={seat.extras}
        onRecheck={onRetry}
        rechecking={seat.rechecking}
      />
    </div>
  );
}

function ActionLabel({
  t,
  row,
  action,
}: {
  readonly t: Translate;
  readonly row: MarketRow;
  readonly action: MarketRowAction;
}) {
  return <>{t(actionLabelKey(row, action))}</>;
}

export interface MarketRowControlsView {
  readonly t: Translate;
  readonly pending: Pending | null;
  readonly progress?: MarketProgress | undefined;
  readonly boardBusy?: boolean | undefined;
  readonly onRequest: (action: MarketRowAction) => void;
  readonly onRetry?: (() => void) | undefined;
  readonly check?: MarketRowCheckControl | undefined;
  readonly onDefault?: ((next: boolean) => void) | undefined;
}

export function MarketRowControls({
  row,
  view,
  compact = false,
}: {
  readonly row: MarketRow;
  readonly view: MarketRowControlsView;
  readonly compact?: boolean | undefined;
}) {
  const { t, pending, progress, boardBusy, onRequest, onRetry, check, onDefault } = view;
  const awaitingRestart = row.signals.includes('pending-restart');
  const running = pending !== null && pending.id === row.id ? pending : null;
  const locked = pending !== null || progress !== undefined;
  const allActions = marketActions(row);
  const listActions = allActions.filter((action) => actionSpecOf(action).confirm.kind !== 'page');
  const actions = compact ? listActions.slice(0, 1) : allActions;
  const switchLocked = marketSwitchLocked(row);
  const depsLocked = row.state === 'missing' && row.version?.installed !== undefined;
  const [confirming, setConfirming] = useState<MarketRowAction | null>(null);
  const defaultBackground = row.defaultKind === 'background';
  const stepText = progressRowStepText(t, progress);
  const selfProgress = row.selfUpdateProgress;
  const selfStep =
    selfProgress === undefined || awaitingRestart ? null : selfUpdateStepText(t, selfProgress);
  const selfSlow = selfProgress?.slow === true ? t('panels.market.stillWorking') : null;
  const shownStep = selfStep ?? stepText;
  const slowText = selfSlow ?? (progress?.slow === true ? t('panels.market.stillWorking') : null);
  const confirmingSpec = confirming === null ? null : actionSpecOf(confirming);
  const confirmingRisk = confirmingSpec?.confirm.kind === 'risk' ? confirmingSpec.confirm : null;
  return (
    <>
      {progress !== undefined ? (
        <span className={styles.marketProgress}>
          <Spinner size={14} />
          {progressLabelOf(t, progress)}
          {shownStep === null ? null : <span className={rightStyles.marketStep}>{shownStep}</span>}
          {slowText === null ? null : <span className={rightStyles.marketReason}>{slowText}</span>}
        </span>
      ) : running !== null && !(awaitingRestart && actionSpecOf(running.action).swapUntil) ? (
        <span className={styles.marketProgress}>
          <Spinner size={14} />
          {t(progressKeyOf(row, running.action))}
          {selfStep === null ? null : <span className={rightStyles.marketStep}>{selfStep}</span>}
          {selfSlow === null ? null : <span className={rightStyles.marketReason}>{selfSlow}</span>}
        </span>
      ) : selfStep !== null ? (
        <span className={styles.marketProgress}>
          <Spinner size={14} />
          {t('panels.market.updating')}
          <span className={rightStyles.marketStep}>{selfStep}</span>
          {selfSlow === null ? null : <span className={rightStyles.marketReason}>{selfSlow}</span>}
        </span>
      ) : row.signals.includes('retry') && onRetry !== undefined ? (
        <Button type="button" size="sm" variant="outline" disabled={locked} onClick={onRetry}>
          {t('panels.market.retry')}
        </Button>
      ) : actions.length === 0 ? (
        <MarketRowCheck t={t} row={row} control={check} locked={locked} />
      ) : (
        <span className={rightStyles.marketActions}>
          {actions.map((action) => {
            const spec = actionSpecOf(action);
            if (spec.shape.control === 'copy-agent') {
              return <CopyAgentButton key={action} t={t} prompt={copyAgentPromptOf(t, row)} />;
            }
            const danger = spec.shape.danger;
            const update = isHighlightAction(action) || depsOnlyInstall(row, action);
            return (
              <Button
                key={action}
                type="button"
                size="sm"
                variant="outline"
                className={danger ? 'wb-dangerAction' : update ? rightStyles.marketUpdateAction : undefined}
                icon={danger ? <IconTrashOutlineRegular size={13} /> : undefined}
                aria-label={
                  danger ? t('panels.market.uninstallLabel', { name: marketRowTitle(row, t) }) : undefined
                }
                disabled={locked}
                onClick={() => {
                  if (spec.confirm.kind === 'risk') setConfirming(action);
                  else onRequest(action);
                }}
              >
                <ActionLabel t={t} row={row} action={action} />
              </Button>
            );
          })}
        </span>
      )}
      <MarketDefaultSwitch
        t={t}
        name={marketRowTitle(row, t)}
        plugin={row.kind === 'plugin'}
        label={t(defaultBackground ? 'panels.market.defaultBackgroundLabel' : 'panels.market.defaultLabel')}
        hint={t(
          depsLocked
            ? 'panels.market.defaultNeedsDeps'
            : switchLocked
              ? 'panels.market.defaultLocked'
              : 'panels.market.defaultHint',
        )}
        defaultShown={row.defaultShown}
        fallbackDefault={progress !== undefined || running !== null}
        disabled={boardBusy === true || locked || switchLocked}
        onDefault={onDefault}
      />
      {confirming === null || confirmingRisk === null ? null : (
        <MarketRiskConfirm
          t={t}
          title={t(confirmingRisk.titleKey)}
          description={t(confirmingRisk.detailKey)}
          acknowledge={t(confirmingRisk.acknowledgeKey)}
          confirm={t(confirmingRisk.yesKey)}
          onCancel={() => setConfirming(null)}
          onConfirm={() => {
            setConfirming(null);
            onRequest(confirming);
          }}
        />
      )}
    </>
  );
}

export interface MarketViewCommon {
  readonly t: Translate;
  readonly snapshotLoading?: boolean | undefined;
  readonly progressOf?: ((row: MarketRow) => MarketProgress | undefined) | undefined;
  readonly terminalOf?: ((row: MarketRow) => TerminalState | undefined) | undefined;
  readonly onDefault?: ((id: string, next: boolean) => void) | undefined;
  readonly boardBusy?: boolean | undefined;
  readonly pending: Pending | null;
  readonly failureOf: (id: string) => MarketFailure | null;
  readonly act: MarketActionsView['act'];
  readonly onConfirming: (id: string | null) => void;
  readonly onOpenDetail?: ((id: string) => void) | undefined;
  readonly check?: MarketRowCheckControl | undefined;
  readonly onRecheck: () => void;
  readonly rechecking: boolean;
}

export interface MarketSectionSpec {
  readonly titleKey?: string | undefined;
  readonly rows: readonly MarketRow[];
  readonly check?: MarketRowCheckControl | undefined;
  readonly failureOf?: ((id: string) => MarketFailure | null) | undefined;
  readonly onRecheck?: (() => void) | undefined;
  readonly rechecking?: boolean | undefined;
  readonly headAction?: ReactNode;
  readonly titleNote?: ReactNode;
  readonly keepHead?: boolean;
}

function MarketLine({ row, view }: { readonly row: MarketRow; readonly view: MarketViewCommon }) {
  const {
    t,
    snapshotLoading,
    pending,
    progressOf,
    terminalOf,
    failureOf,
    act,
    onConfirming,
    onDefault,
    onOpenDetail,
    check,
    boardBusy,
    onRecheck,
    rechecking,
  } = view;
  const progress = progressOf?.(row);
  const terminal = terminalOf?.(row);
  const failure = failureOf(row.id);
  const onAct = (action: MarketRowAction): void => {
    if (actionSpecOf(action).confirm.kind === 'page') onConfirming(row.id);
    else void act(row.id, action);
  };
  const onApprove = (): void => {
    const approval = marketApprovalOf(failure);
    if (approval !== null) void act(row.id, approval.action, { approvedBuilds: approval.approvedBuilds });
  };
  const title = marketRowTitle(row, t);
  const running = pending !== null && pending.id === row.id;
  const quiet =
    row.kind === 'workbench' &&
    row.state === 'installed' &&
    row.hint === undefined &&
    row.problem === undefined &&
    row.note === undefined &&
    row.selfUpdateProgress === undefined;
  const clickable = row.pkg !== undefined && onOpenDetail !== undefined;
  const seat = marketRowSeatOf({ t, row, failure, rechecking });
  const retry =
    seat.kind === 'none' ? undefined : marketRetryRunOf(seat.retry, { onAct, onRecheck });
  return (
    <li className={rightStyles.marketRow} data-open={clickable ? 'true' : undefined}>
      <span className={rightStyles.marketIcon} aria-hidden="true">
        {packageIcon(marketRowKind(row))}
      </span>

      <div className={rightStyles.marketMain}>
        <span className={rightStyles.marketName}>
          {clickable ? (
            <button
              type="button"
              className={rightStyles.marketNameOpen}
              aria-label={t('panels.market.openDetail', { name: title })}
              onClick={() => onOpenDetail?.(row.id)}
            >
              {title}
            </button>
          ) : (
            title
          )}
          {row.version === undefined ? null : (
            <span className={rightStyles.marketVersion}>
              {row.version.installed !== undefined &&
              row.version.latest !== undefined &&
              row.version.installed !== row.version.latest
                ? t('panels.market.versionArrow', {
                    from: row.version.installed,
                    to: row.version.latest,
                  })
                : (row.version.installed ?? row.version.latest ?? '')}
            </span>
          )}
          {row.local === true ? (
            <span className={rightStyles.marketLocalTag}>{t('panels.market.localMark')}</span>
          ) : null}
        </span>
        <MarketLineStatus
          t={t}
          row={row}
          quiet={quiet}
          running={running}
          terminal={terminal}
          progress={progress}
          snapshotLoading={snapshotLoading}
        />
      </div>

      <div className={rightStyles.marketEnd}>
        <MarketRowControls
          row={row}
          view={{
            t,
            pending,
            progress,
            boardBusy,
            check,
            onDefault: onDefault === undefined ? undefined : (next) => onDefault(row.id, next),
            onRequest: onAct,
            onRetry: onRecheck,
          }}
          compact
        />
      </div>

      {seat.kind === 'problem' ? (
        <div className={rightStyles.marketFailureSeat}>
          <FailureCard
            t={t}
            model={seat.model}
            extras={seat.model}
            onRecheck={retry ?? onRecheck}
            rechecking={seat.rechecking}
          />
        </div>
      ) : null}

      <MarketRowFailure
        t={t}
        seat={seat.kind === 'failure' ? seat : null}
        onRetry={retry ?? onRecheck}
        onApprove={onApprove}
      />
    </li>
  );
}

export function MarketSection({
  view,
  section,
}: {
  readonly view: MarketViewCommon;
  readonly section: MarketSectionSpec;
}) {
  const { titleKey, rows, check, failureOf, onRecheck, rechecking, headAction, titleNote, keepHead } = section;
  if (rows.length === 0 && keepHead !== true) return null;
  const rowView: MarketViewCommon = {
    ...view,
    ...(check === undefined ? {} : { check }),
    ...(failureOf === undefined ? {} : { failureOf }),
    ...(onRecheck === undefined ? {} : { onRecheck }),
    ...(rechecking === undefined ? {} : { rechecking }),
  };
  const { t } = rowView;
  return (
    <section className={rightStyles.marketSection}>
      {titleKey === undefined ? null : (
        <div className={rightStyles.marketSectionHead}>
          <h2 className={rightStyles.marketSectionTitle}>{t(titleKey)}</h2>
          {titleNote === undefined ? null : titleNote}
          {headAction === undefined ? null : (
            <span className={rightStyles.marketSectionAction}>{headAction}</span>
          )}
        </div>
      )}
      {rows.length === 0 ? null : (
        <ul className={rightStyles.marketList}>
          {rows.map((row) => (
            <MarketLine key={row.id} row={row} view={rowView} />
          ))}
        </ul>
      )}
    </section>
  );
}
