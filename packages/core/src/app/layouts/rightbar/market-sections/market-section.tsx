import { Fragment, createElement as h, useEffect, useState } from 'react';
import type { ReactNode, Translate } from '@dsh-workbench/shared';
import { Spinner } from '@dsh-workbench/shared';
import { Tip } from '@/shared/components/Tip';
import {
  Button,
  IconTrashOutlineRegular,
  Switch,
} from '@deepseek-ai/dsh-client-ui-primitives';
import type { MarketFailure, MarketRow, MarketRowAction } from '../market-rows/market-row-types';
import type { MarketProgress, TerminalState } from '../market-rows/market-display';
import {
  marketActions,
  marketRowTitle,
  marketSwitchLocked,
} from '../market-rows/market-rows';
import { MarketLineStatus } from './market-line-status';
import { CONFIRM_ACTIONS } from '../market-state/market-actions';
import {
  progressLabelOf,
  progressRowStepText,
  selfUpdateStepText,
} from '../market-rows/market-progress-text';
import { MarketRiskConfirm } from '../market-detail/market-risk-confirm';
import { MarketRowCheck, type MarketRowCheckControl } from './market-row-check';
import {
  UPDATE_ACTIONS,
  actionLabelKey,
  copyAgentPromptOf,
  depsOnlyInstall,
  progressKeyOf,
  type Pending,
} from '../market-rows/market-view-text';
import { CopyAgentButton } from '../market-detail/market-copy-button';
import { packageIcon, marketRowKind } from '../market-rows/market-row-icon';
import type { MarketSectionIcon } from './market-section-icon';
import { BuildApproval } from '../failure/BuildApproval';
import { FailureCard } from '../failure/FailureCard';
import { failureCardOf, failureCodeTitleOf } from '../failure/failure-card-text';
import { failureFactOf } from '../failure/market-failure-action';
import { problemActionOf, rowProblemCardOf, selfUpdateFailureCardOf } from '../failure/market-problem-card';
import styles from '../../market/MarketPage.module.css';


export function MarketRowFailure({
  t,
  failure,
  onRecheck,
  rechecking,
  onApprove,
}: {
  readonly t: Translate;
  readonly failure: MarketFailure | null;
  readonly onRecheck: () => void;
  readonly rechecking: boolean;
  readonly onApprove?: (() => void) | undefined;
}) {
  if (failure === null) return null;
  const builds = failure.pendingBuilds ?? [];
  if (builds.length > 0 && onApprove !== undefined) {
    return (
      <div className={styles.marketFailureSeat}>
        <BuildApproval t={t} packages={builds} action={failure.action} onApprove={onApprove} />
      </div>
    );
  }
  const selfUpdate =
    failure.id === 'workbench:self' &&
    (failure.failure === undefined || failure.code === 'write-failed');
  const selfUpdateCardExtras = {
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
  if (model !== undefined) {
    return (
      <div className={styles.marketFailureSeat}>
        <FailureCard
          t={t}
          model={model}
          extras={failure.card ?? (selfUpdate ? selfUpdateCardExtras : undefined)}
          onRecheck={onRecheck}
          rechecking={rechecking}
        />
      </div>
    );
  }
  return (
    <div className={styles.marketFailureSeat}>
      <FailureCard
        t={t}
        model={{
          title: failureCodeTitleOf(failure.code, t) ?? t('panels.market.failure.operation'),
          fact: failureFactOf(failure, t),
          command: failure.command ?? '',
          output: failure.detail ?? '',
          exitCode: failure.exitCode ?? null,
          fixLabel: '',
          fix: '',
        }}
        extras={{
          hideRetry: true,
          outputLabel: t('panels.market.failure.showOutput'),
          hideOutputLabel: t('panels.market.failure.hideOutput'),
        }}
        onRecheck={onRecheck}
        rechecking={rechecking}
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

export function MarketRowControls({
  t,
  row,
  pending,
  progress,
  boardBusy,
  onRequest,
  onRetry,
  check,
  onDefault,
  compact = false,
}: {
  readonly t: Translate;
  readonly row: MarketRow;
  readonly pending: Pending | null;
  readonly progress?: MarketProgress | undefined;
  readonly boardBusy?: boolean | undefined;
  readonly onRequest: (action: MarketRowAction) => void;
  readonly onRetry?: (() => void) | undefined;
  readonly check?: MarketRowCheckControl | undefined;
  readonly onDefault?: ((next: boolean) => void) | undefined;
  readonly compact?: boolean | undefined;
}) {
  const awaitingRestart = row.workbench === true && row.state === 'pending-restart';
  const running = pending !== null && pending.id === row.id ? pending : null;
  const locked = pending !== null || progress !== undefined;
  const allActions = marketActions(row);
  const actions = compact ? allActions.slice(0, 1) : allActions;
  const switchLocked = marketSwitchLocked(row);
  const depsLocked = row.state === 'missing' && row.version?.installed !== undefined;
  const [confirm, setConfirm] = useState<'migration' | 'dismiss' | null>(null);
  const [lastDefault, setLastDefault] = useState(row.defaultShown);
  useEffect(() => {
    if (row.defaultShown !== undefined) setLastDefault(row.defaultShown);
  }, [row.defaultShown]);
  const shownDefault =
    row.defaultShown ?? (progress !== undefined || running !== null ? lastDefault : undefined);
  const stepText = progressRowStepText(t, progress);
  const selfProgress = row.selfUpdateProgress;
  const selfStep =
    selfProgress === undefined || awaitingRestart ? null : selfUpdateStepText(t, selfProgress);
  const selfSlow = selfProgress?.slow === true ? t('panels.market.stillWorking') : null;
  const shownStep = selfStep ?? stepText;
  const slowText = selfSlow ?? (progress?.slow === true ? t('panels.market.stillWorking') : null);
  return (
    <>
      {progress !== undefined ? (
        <span className={styles.marketProgress}>
          <Spinner size={14} />
          {progressLabelOf(t, progress)}
          {shownStep === null ? null : <span className={styles.marketStep}>{shownStep}</span>}
          {slowText === null ? null : <span className={styles.marketReason}>{slowText}</span>}
        </span>
      ) : running !== null && !(awaitingRestart && running.action === 'update-workbench') ? (
        <span className={styles.marketProgress}>
          <Spinner size={14} />
          {t(progressKeyOf(row, running.action))}
          {selfStep === null ? null : <span className={styles.marketStep}>{selfStep}</span>}
          {selfSlow === null ? null : <span className={styles.marketReason}>{selfSlow}</span>}
        </span>
      ) : selfStep !== null ? (
        <span className={styles.marketProgress}>
          <Spinner size={14} />
          {t('panels.market.updating')}
          <span className={styles.marketStep}>{selfStep}</span>
          {selfSlow === null ? null : <span className={styles.marketReason}>{selfSlow}</span>}
        </span>
      ) : row.confirmRetry === true && onRetry !== undefined ? (
        <Button type="button" size="sm" variant="outline" disabled={locked} onClick={onRetry}>
          {t('panels.market.retry')}
        </Button>
      ) : actions.length === 0 ? (
        <MarketRowCheck t={t} row={row} control={check} locked={locked} />
      ) : (
        <span className={styles.marketActions}>
          {actions.map((action) => {
            if (action === 'ask-agent') {
              return <CopyAgentButton key={action} t={t} prompt={copyAgentPromptOf(t, row)} />;
            }
            const danger = CONFIRM_ACTIONS.some((one) => one === action);
            const update = UPDATE_ACTIONS.includes(action) || depsOnlyInstall(row, action);
            return (
              <Button
                key={action}
                type="button"
                size="sm"
                variant="outline"
                className={danger ? 'wb-dangerAction' : update ? styles.marketUpdateAction : undefined}
                icon={danger ? <IconTrashOutlineRegular size={13} /> : undefined}
                aria-label={
                  danger ? t('panels.market.uninstallLabel', { name: marketRowTitle(row, t) }) : undefined
                }
                disabled={locked}
                onClick={() => {
                  if (action === 'migrate-workbench') setConfirm('migration');
                  else if (action === 'dismiss-followup') setConfirm('dismiss');
                  else onRequest(action);
                }}
              >
                <ActionLabel t={t} row={row} action={action} />
              </Button>
            );
          })}
        </span>
      )}
      {shownDefault === undefined ? null : (
        <Tip
          label={t(
            depsLocked
              ? 'panels.market.defaultNeedsDeps'
              : switchLocked
                ? 'panels.market.defaultLocked'
                : 'panels.market.defaultHint',
          )}
        >
          <span className={styles.marketSwitchSeat}>
            <Switch
              checked={shownDefault}
              disabled={boardBusy === true || locked || switchLocked}
              label={`${marketRowTitle(row, t)} · ${t('panels.market.defaultLabel')}`}
              onChange={(next) => onDefault?.(next)}
            />
          </span>
        </Tip>
      )}
      {confirm === null ? null : (
        <MarketRiskConfirm
          t={t}
          title={t(confirm === 'migration' ? 'panels.market.migrateConfirmTitle' : 'panels.market.dismissFollowUpTitle')}
          description={t(confirm === 'migration' ? 'panels.market.migrateConfirmDetail' : 'panels.market.dismissFollowUpDetail')}
          acknowledge={t(confirm === 'migration' ? 'panels.market.migrateConfirmAck' : 'panels.market.dismissFollowUpAck')}
          confirm={t(confirm === 'migration' ? 'panels.market.migrateConfirmYes' : 'panels.market.dismissFollowUpYes')}
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            const action = confirm === 'migration' ? 'migrate-workbench' : 'dismiss-followup';
            setConfirm(null);
            onRequest(action);
          }}
        />
      )}
    </>
  );
}

function MarketLine({
  t,
  row,
  snapshotLoading,
  pending,
  progress,
  terminal,
  failure,
  onAct,
  onApprove,
  onDefault,
  onOpenDetail,
  check,
  boardBusy,
  onRecheck,
  rechecking,
}: {
  t: Translate;
  row: MarketRow;
  snapshotLoading?: boolean | undefined;
  pending: Pending | null;
  progress?: MarketProgress | undefined;
  terminal?: TerminalState | undefined;
  failure: MarketFailure | null;
  onAct: (action: MarketRowAction) => void;
  onApprove?: (() => void) | undefined;
  onDefault?: ((next: boolean) => void) | undefined;
  onOpenDetail?: ((id: string) => void) | undefined;
  check?: MarketRowCheckControl | undefined;
  boardBusy?: boolean | undefined;
  onRecheck: () => void;
  rechecking: boolean;
}) {
  const title = marketRowTitle(row, t);
  const running = pending !== null && pending.id === row.id;
  const quiet =
    row.workbench === true &&
    row.state === 'installed' &&
    row.hint === undefined &&
    row.problem === undefined &&
    row.note === undefined &&
    row.selfUpdateProgress === undefined;
  const clickable = row.pkg !== undefined && onOpenDetail !== undefined;
  const problemModel = row.problem === undefined ? undefined : rowProblemCardOf(t, row);
  const problemAction = (): void => {
    const action = problemActionOf(row);
    if (action === undefined) onRecheck();
    else onAct(action);
  };
  const failureAction =
    failure?.onRetry ?? (failure?.retry === undefined ? onRecheck : () => onAct(failure.retry as MarketRowAction));
  return (
    <li className={styles.marketRow} data-open={clickable ? 'true' : undefined}>
      <span className={styles.marketIcon} aria-hidden="true">
        {packageIcon(marketRowKind(row))}
      </span>

      <div className={styles.marketMain}>
        <span className={styles.marketName}>
          {clickable ? (
            <button
              type="button"
              className={styles.marketNameOpen}
              aria-label={t('panels.market.openDetail', { name: title })}
              onClick={() => onOpenDetail?.(row.id)}
            >
              {title}
            </button>
          ) : (
            title
          )}
          {row.versionLabel === undefined ? null : (
            <span className={styles.marketVersion}>{row.versionLabel}</span>
          )}
          {row.version === undefined || row.versionLabel !== undefined ? null : (
            <span className={styles.marketVersion}>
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
            <span className={styles.marketLocalTag}>{t('panels.market.localMark')}</span>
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

      <div className={styles.marketEnd}>
        <MarketRowControls
          t={t}
          row={row}
          pending={pending}
          progress={progress}
          boardBusy={boardBusy}
          check={check}
          onDefault={(next) => onDefault?.(next)}
          onRequest={(action) => onAct(action)}
          onRetry={onRecheck}
          compact
        />
      </div>

      {problemModel === undefined || failure !== null ? null : (
        <div className={styles.marketFailureSeat}>
          <FailureCard t={t} model={problemModel} extras={problemModel} onRecheck={problemAction} rechecking={rechecking} />
        </div>
      )}

      <MarketRowFailure
        t={t}
        failure={failure}
        onRecheck={failureAction}
        rechecking={rechecking}
        onApprove={onApprove}
      />
    </li>
  );
}

export function MarketSection({
  t,
  snapshotLoading,
  titleKey,
  icon,
  rows,
  pending,
  progressOf,
  terminalOf,
  failureOf,
  act,
  confirmActions,
  onConfirming,
  onDefault,
  onOpenDetail,
  check,
  boardBusy,
  headAction,
  titleNote,
  keepHead,
  onRecheck,
  rechecking,
}: {
  readonly t: Translate;
  readonly snapshotLoading?: boolean | undefined;
  readonly titleKey?: string;
  readonly icon?: MarketSectionIcon;
  readonly rows: readonly MarketRow[];
  readonly pending: Pending | null;
  readonly progressOf?: ((row: MarketRow) => MarketProgress | undefined) | undefined;
  readonly terminalOf?: ((row: MarketRow) => TerminalState | undefined) | undefined;
  readonly failureOf: (id: string) => MarketFailure | null;
  readonly act: (id: string, action: MarketRowAction, options?: { approvedBuilds?: readonly string[] | undefined }) => Promise<void>;
  readonly onDefault?: ((id: string, next: boolean) => void) | undefined;
  readonly onOpenDetail?: ((id: string) => void) | undefined;
  readonly check?: MarketRowCheckControl | undefined;
  readonly boardBusy?: boolean | undefined;
  readonly confirmActions: readonly MarketRowAction[];
  readonly onConfirming: (id: string | null) => void;
  readonly headAction?: ReactNode;
  readonly titleNote?: ReactNode;
  readonly keepHead?: boolean;
  readonly onRecheck: () => void;
  readonly rechecking: boolean;
}) {
  if (rows.length === 0 && keepHead !== true) return null;
  const request = (id: string, action: MarketRowAction): void => {
    if (confirmActions.includes(action)) onConfirming(id);
    else void act(id, action);
  };
  return (
    <section className={styles.marketSection}>
      {titleKey === undefined ? null : (
        <div className={styles.marketSectionHead}>
          <span className={styles.marketSectionIcon} aria-hidden="true">
            {icon}
          </span>
          <h2 className={styles.marketSectionTitle}>{t(titleKey)}</h2>
          <span className={styles.marketSectionCount}>{rows.length}</span>
          {titleNote === undefined ? null : titleNote}
          {headAction === undefined ? null : (
            <span className={styles.marketSectionAction}>{headAction}</span>
          )}
        </div>
      )}
      {rows.length === 0 ? null : (
        <ul className={styles.marketList}>
          {rows.map((row) => (
            <MarketLine
              key={row.id}
              t={t}
              row={row}
              snapshotLoading={snapshotLoading}
              pending={pending}
              progress={progressOf?.(row)}
              terminal={terminalOf?.(row)}
              failure={failureOf(row.id)}
              onAct={(action) => request(row.id, action)}
              onApprove={() => {
                const failed = failureOf(row.id);
                if (failed?.pendingBuilds !== undefined && failed.action !== undefined) {
                  void act(row.id, failed.action, { approvedBuilds: failed.pendingBuilds });
                }
              }}
              onDefault={(next) => onDefault?.(row.id, next)}
              onOpenDetail={onOpenDetail}
              check={check}
              boardBusy={boardBusy}
              onRecheck={onRecheck}
              rechecking={rechecking}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
