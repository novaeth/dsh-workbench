import type { StateDotState } from '@deepseek-ai/dsh-client-ui-primitives';
import { Fragment, createElement as h, useEffect, useState, type ReactElement } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { installOutcomeOf, Spinner } from '@dsh-workbench/shared';
import { useMarketJournal } from '../hooks/use-market-snapshot';
import { PROGRESS_CATEGORY_ORDER, progressCategoryOf } from '../market-rows/market-progress-text';
import type { ProgressCategory } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { runtimeTermsOf } from '@/shared/hooks/data/runtime-terms';
import styles from './AddModule.module.css';
import { AddModuleWarning } from './AddModuleWarning';

import {
  IconCheckCircleFillRegular,
  IconWarningOutlineRegular,
  StateDot,
} from '@deepseek-ai/dsh-client-ui-primitives';

import type { InstallFailure } from '@dsh-workbench/shared';
import type {
  BundleSupplyNeed,
  BundleSupplyPayload,
} from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { failureReason, restartWhy, resultKindOf, supplyCauseKey, supplyKey } from './add-module-failure';
import type { AddModuleState } from './use-add-module';
import type { MarketAddTaskOutcome } from '../market-detail/market-add-task-types';

export interface AddModuleResultView {
  readonly outcome: MarketAddTaskOutcome | null;
  readonly failure: string | null;
  readonly installFailure: InstallFailure | null;
  readonly detail?: string | null | undefined;
  readonly builds: readonly string[];
}

const SUPPLY_TONES: Readonly<Record<string, string>> = {
  'pending-restart': `${styles.note} ${styles.noteWarn}`,
  'not-a-module': `${styles.note} ${styles.noteWarn}`,
  failed: `${styles.note} ${styles.noteError}`,
};

function supplyTone(state: string): string {
  return SUPPLY_TONES[state] ?? styles.note;
}

interface PendingCategory {
  readonly key: string;
  readonly label: string;
}

interface PendingView {
  readonly categories: readonly PendingCategory[];
  readonly current: number;
}

function categoryLabelOf(t: Translate, key: ProgressCategory): string {
  return t(`panels.market.category.installing.${key}`);
}

function PendingStages({ view }: { view: PendingView }) {
  return (
    <ol className={styles.steps}>
      {view.categories.map((category, index) => (
        <li
          key={`${String(index)}:${category.key}`}
          className={styles.step}
          data-state={index < view.current ? 'done' : index === view.current ? 'current' : 'pending'}
        >
          <span className={styles.stepMark} aria-hidden="true" />
          <span className={styles.stepLabel}>{category.label}</span>
        </li>
      ))}
    </ol>
  );
}

function pendingViewOf(t: Translate): PendingView {
  return {
    categories: PROGRESS_CATEGORY_ORDER.map((key) => ({ key, label: categoryLabelOf(t, key) })),
    current: 0,
  };
}

export function AddModulePendingLive({ t, requestId }: { t: Translate; requestId: string | null }) {
  const journal = useMarketJournal(0);
  const activity =
    requestId === null ? undefined : journal.value?.activity.find((entry) => entry.requestId === requestId);
  const progress = activity?.progress;
  const [view, setView] = useState<PendingView>(() => pendingViewOf(t));
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setView(pendingViewOf(t));
  }, [requestId, t]);
  useEffect(() => {
    if (progress === undefined) return;
    const key = progressCategoryOf(progress);
    if (key === undefined) return;
    const index = PROGRESS_CATEGORY_ORDER.indexOf(key);
    if (index < 0) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setView((previous) =>
      index <= previous.current ? previous : { categories: previous.categories, current: index },
    );
  }, [progress, t]);
  return <AddModulePending t={t} kind="installing" view={view} />;
}

export function AddModulePending({
  t,
  kind,
  view,
}: {
  t: Translate;
  kind: 'inspecting' | 'installing';
  view?: PendingView | undefined;
}) {
  return (
    <div className={styles.body}>
      <div className={styles.progressHead}>
        <span className={styles.progressIcon} aria-hidden="true">
          <Spinner size={20} />
        </span>
        <h2 className={styles.pendingTitle} role="status">
          {kind === 'inspecting' ? t('panels.market.add.classifying') : t('panels.market.add.installingTitle')}
        </h2>
      </div>
      {view === undefined ? null : <PendingStages view={view} />}
    </div>
  );
}

export function AddModulePreview({ t, state }: { t: Translate; state: AddModuleState }) {
  const preview = state.preview;
  if (preview === null) return null;
  const source = preview.source;
  const plugin = preview.kind === 'plugin';
  const pluginName = plugin ? preview.pluginName : undefined;
  const registry = source.kind === 'registry' ? source.registry : '';

  return (
    <div className={styles.body}>
      <div className={styles.subject}>
        <p className={styles.subjectName}>
          {preview.name === '' ? t('panels.market.add.unknownModule') : preview.name}
        </p>
        {preview.version === '' ? null : (
          <p className={styles.subjectMeta}>
            {t('panels.market.add.installVersion', { version: preview.version })}
          </p>
        )}
        {pluginName === undefined || pluginName === preview.name ? null : (
          <p className={styles.subjectMeta}>{t('panels.market.add.pluginAlias', { name: pluginName })}</p>
        )}
        {preview.description === '' ? null : <p className={styles.subjectDesc}>{preview.description}</p>}
        {registry === '' ? null : <p className={styles.subjectMeta}>{registry}</p>}
        {source.kind === 'git' ? (
          <p className={styles.subjectMeta}>{t('panels.market.add.sourceRepo', { repo: source.repo })}</p>
        ) : null}
        {source.kind === 'git' && source.ref !== undefined ? (
          <p className={styles.subjectMeta}>
            {t(source.refKind === 'branch' ? 'panels.market.add.sourceBranch' : 'panels.market.add.sourceRef', {
              ref: source.ref,
            })}
          </p>
        ) : null}
        {source.kind === 'git' && source.dir !== undefined ? (
          <p className={styles.subjectMeta}>{t('panels.market.add.sourceDirectory', { path: source.dir })}</p>
        ) : null}
        {source.kind === 'path' ? (
          <p className={styles.subjectMeta}>{t('panels.market.add.sourceDir', { path: source.dir })}</p>
        ) : null}
        {preview.origins.length === 0 ? null : (
          <p className={styles.subjectMeta}>
            {t('panels.market.add.origins', { origins: preview.origins.join(', ') })}
          </p>
        )}
      </div>
      {plugin ? <p className={styles.result}>{t('panels.market.add.pluginPreview', runtimeTermsOf(t))}</p> : null}
    </div>
  );
}

function ScreenHero({
  tone,
  role,
  icon,
  title,
}: {
  readonly tone: Extract<StateDotState, 'done' | 'error' | 'idle' | 'warning'>;
  readonly role: 'status' | 'alert';
  readonly icon: ReactElement;
  readonly title: string;
}) {
  return (
    <div className={styles.hero}>
      <span className={styles.heroIcon} data-state={tone} aria-hidden="true">
        {icon}
      </span>
      <h2 className={styles.wizardTitle} role={role}>
        {title}
      </h2>
    </div>
  );
}

function detailBlock(t: Translate, detail: string): ReactElement | null {
  if (detail === '') return null;
  return (
    <Fragment>
      <p className={styles.detailLabel}>{t('panels.market.add.details')}</p>
      <p className={styles.detail}>{detail}</p>
    </Fragment>
  );
}

function restartNote(t: Translate, why: string | undefined): ReactElement {
  return (
    <Fragment>
      <p className={styles.resultWarn}>{t('panels.market.add.doneRestart')}</p>
      {why === undefined ? null : <p className={styles.resultMeta}>{why}</p>}
    </Fragment>
  );
}

export function AddModuleFailure({ t, state }: { t: Translate; state: AddModuleResultView }) {
  const failure = state.installFailure;
  const output = [(failure?.output ?? '').trim(), (state.detail ?? '').trim()].find((one) => one !== '') ?? '';
  const detail = [failure?.command.trim() ?? '', output].filter((one) => one !== '').join('\n');
  return (
    <div className={styles.body}>
      <ScreenHero
        tone="error"
        role="alert"
        icon={<IconWarningOutlineRegular size={28} />}
        title={t('panels.market.add.failedTitle')}
      />

      {state.failure === null ? null : <AddModuleWarning>{state.failure}</AddModuleWarning>}

      {detailBlock(t, detail)}
    </div>
  );
}

export function AddModuleLateResult({
  t,
  spec,
  version,
  application,
}: {
  readonly t: Translate;
  readonly spec: string;
  readonly version?: string | undefined;
  readonly application?: string | undefined;
}) {
  return (
    <div className={styles.body}>
      <ScreenHero
        tone="done"
        role="status"
        icon={<IconCheckCircleFillRegular size={28} />}
        title={t('panels.market.add.installedTitle')}
      />
      <div className={styles.subject}>
        <p className={styles.subjectName}>{spec}</p>
        {version === undefined ? null : (
          <p className={styles.subjectMeta}>
            {t('panels.market.add.installVersion', { version })}
          </p>
        )}
      </div>
      {application === 'restart-required' ? (
        <p className={styles.resultWarn}>{t('panels.market.add.doneRestart')}</p>
      ) : (
        <p className={styles.result}>{t('panels.market.add.tookEffect')}</p>
      )}
    </div>
  );
}

function needLabel(t: Translate, need: BundleSupplyNeed): string {
  const key =
    need.kind === 'extension'
      ? 'panels.market.add.supplyNeedExtension'
      : need.kind === 'lib'
        ? 'panels.market.add.supplyNeedLib'
        : need.kind === 'bin'
          ? 'panels.market.add.supplyNeedBin'
          : undefined;
  return key === undefined ? need.name : t(key, { name: need.name });
}

function SupplyFailureNote({
  t,
  supply,
}: {
  readonly t: Translate;
  readonly supply: BundleSupplyPayload;
}) {
  const need = supply.need;
  if (need === undefined) {
    return (
      <p className={`${styles.note} ${styles.noteError}`}>
        {t('panels.market.add.supplyFailed', { reason: supply.reason ?? '' })}
      </p>
    );
  }
  const remaining = supply.remaining ?? [];
  return (
    <div className={styles.partialNote}>
      <p className={styles.partialNoteTitle}>
        {t('panels.market.add.supplyNeedLine', { need: needLabel(t, need) })}
      </p>
      {supply.cause === undefined ? null : (
        <p className={styles.partialNoteWarn}>{t(supplyCauseKey(supply.cause))}</p>
      )}
      {remaining.length === 0 ? null : (
        <p className={styles.partialNoteText}>
          {t('panels.market.add.supplyRemaining', {
            count: String(remaining.length),
            names: remaining.map((one) => needLabel(t, one)).join('、'),
          })}
        </p>
      )}
    </div>
  );
}

export function AddModuleResult({ t, state }: { t: Translate; state: AddModuleResultView }) {
  const outcome = state.outcome;
  if (outcome === null) return null;
  const installOutcome = installOutcomeOf(outcome.change);
  const reason = failureReason(installOutcome.code, installOutcome.verdict, t, outcome.change);
  const supply = supplyKey(outcome.supply.state);
  const builds = state.builds;
  const plugin = outcome.plugin;
  const kind = resultKindOf({
    change: outcome.change,
    supplyState: outcome.supply.state,
    plugin: plugin !== undefined,
  });
  const partial = kind === 'supply-failed';
  const name = outcome.module.kind === 'module' ? outcome.module.unit : outcome.module.pkg;
  const why = restartWhy(outcome.change, t);
  const approving = builds.length > 0;
  const detail = [
    (outcome.change.errorDetail ?? '').trim(),
    partial && outcome.supply.need !== undefined ? (outcome.supply.reason ?? '').trim() : '',
  ]
    .filter((one) => one !== '')
    .join('\n\n');

  return (
    <div className={styles.body}>
      <ScreenHero
        tone={
          kind === 'failed'
            ? 'error'
            : partial
              ? 'warning'
              : kind === 'cancelled' || kind === 'overridden'
                ? 'idle'
                : 'done'
        }
        role={kind === 'failed' ? 'alert' : 'status'}
        icon={
          kind === 'failed' || partial ? (
            <IconWarningOutlineRegular size={28} />
          ) : kind === 'cancelled' || kind === 'overridden' ? (
            <StateDot state="idle" size={28} />
          ) : (
            <IconCheckCircleFillRegular size={28} />
          )
        }
        title={
          kind === 'failed'
            ? t('panels.market.add.failedTitle')
            : kind === 'cancelled'
              ? t('panels.market.add.cancelledTitle')
              : partial
                ? t('panels.market.add.partialTitle')
                : t('panels.market.add.installedTitle')
        }
      />

      <div className={styles.subject}>
        <p className={styles.subjectName}>{outcome.module.pkg}</p>
        {name === outcome.module.pkg ? null : <p className={styles.subjectMeta}>{name}</p>}
        {outcome.module.version === undefined ? null : (
          <p className={styles.subjectMeta}>
            {t('panels.market.add.installVersion', { version: outcome.module.version })}
          </p>
        )}
      </div>

      {approving ? null : kind === 'plugin' && plugin !== undefined ? (
        <p className={styles.result}>{t('panels.market.add.installedPlugin', { ...runtimeTermsOf(t), name: plugin.name ?? plugin.pkg })}</p>
      ) : kind === 'failed' ? (
        <AddModuleWarning>{t('panels.market.add.failed', { reason })}</AddModuleWarning>
      ) : kind === 'restart' ? (
        restartNote(t, why)
      ) : kind === 'overridden' ? (
        <p className={styles.resultWarn}>{t('panels.market.failure.code.overridden')}</p>
      ) : kind === 'quiet' || kind === 'cancelled' || partial ? null : (
        <p className={styles.result}>{t('panels.market.add.tookEffect')}</p>
      )}

      {partial && outcome.change.application === 'restart-required' ? restartNote(t, why) : null}

      {builds.length === 0 ? null : (
        <div className={styles.approval}>
          <p className={styles.approvalTitle}>{t('panels.market.approve.title')}</p>
          <p className={styles.approvalText}>
            {t('panels.market.approve.hint', { packages: builds.join('、') })}
          </p>
          <p className={styles.approvalCaution}>{t('panels.market.approve.caution')}</p>
        </div>
      )}

      {approving ? null : partial ? (
        <SupplyFailureNote t={t} supply={outcome.supply} />
      ) : supply === undefined ||
        (outcome.supply.state !== 'failed' && (kind === 'failed' || kind === 'cancelled')) ? null : (
        <p className={supplyTone(outcome.supply.state)}>{t(supply, { reason: outcome.supply.reason ?? '' })}</p>
      )}
      {state.failure === null || approving ? null : <p className={styles.problem}>{state.failure}</p>}
      {approving ? null : detailBlock(t, detail)}
    </div>
  );
}
