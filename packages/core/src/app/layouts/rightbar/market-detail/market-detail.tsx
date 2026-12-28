import { Fragment, createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { Tag } from '@deepseek-ai/dsh-client-ui-primitives';
import type { MarketFailure, MarketRow, MarketRowAction } from '../market-rows/market-row-types';
import { MARKET_STATE_KEY, marketRowTitle, marketToneOf } from '../market-rows/market-rows';
import { marketRowKind, packageIcon } from '../market-rows/market-row-icon';
import type { Pending } from '../market-rows/market-pending-rows';
import { terminalTextOf } from '../market-state/market-terminal';
import type { SharedState } from './market-shared-rows';
import type { PackageKind } from '../market-rows/market-row-icon';
import { MarketRowControls, MarketRowFailure } from '../market-sections/market-section';
import { marketDetailTitle } from './market-detail-title';
import { FailureCard } from '../failure/FailureCard';
import { problemCardCarriesNote } from '../failure/market-problem-card';
import { marketRetryRunOf, marketRowSeatOf } from '../failure/market-failure-seat';
import { SharedActions } from '../shell/shared-actions';
import { marketDetailFacts, type MarketRuntimeFact } from './market-detail-facts';
import type { MarketProgress, TerminalState } from '../market-rows/market-display';
import { dependencyRowActions, type DetailDependency } from './market-detail-deps';
import { DependencyLine } from '../board/dependency-line';
import { CopyAgentButton } from './market-copy-button';
import { detailFacts } from '../../market/detail/detail-facts';
import {
  installedDescription,
  installedDetailPanel,
  marketDetailShell,
  type InstalledDetailCommonProps,
} from './installed-detail-parts';
import styles from '../../market/MarketPage.module.css';

const DEPENDENCY_ICON_KIND: Readonly<Record<DetailDependency['kind'], PackageKind>> = {
  extension: 'plugin',
  lib: 'lib',
  bin: 'command',
  env: 'env',
};

const DEPENDENCY_STATE: Readonly<Record<DetailDependency['status'], SharedState>> = {
  ok: 'installed',
  outdated: 'outdated',
  unsatisfied: 'unsatisfied',
  missing: 'missing',
  unchecked: 'unchecked',
};

const DEPENDENCY_KIND_KEY: Readonly<Record<DetailDependency['kind'], string>> = {
  extension: 'panels.market.depKindExtension',
  lib: 'panels.market.depKindLib',
  bin: 'panels.market.depKindBin',
  env: 'panels.market.depKindEnv',
};


export interface MarketDetailProps extends InstalledDetailCommonProps {
  readonly t: Translate;
  readonly row: MarketRow;
  readonly pending: Pending | null;
  readonly progress?: MarketProgress | undefined;
  readonly terminal?: TerminalState | undefined;
  readonly failure: MarketFailure | null;
  readonly notice: string | null;
  readonly boardBusy?: boolean | undefined;
  readonly onBack: () => void;
  readonly onRequest: (action: MarketRowAction) => void;
  readonly onDefault?: ((next: boolean) => void) | undefined;
  readonly onApproveBuilds?: (() => void) | undefined;
  readonly dependencies?: readonly DetailDependency[] | undefined;
  readonly depsUnknown?: boolean | undefined;
  readonly runtime?: MarketRuntimeFact | undefined;
  readonly onEditRegistry?: (() => void) | undefined;
  readonly registryOverride?: string | null | undefined;
}

export function MarketDetail({
  t,
  row,
  pending,
  progress,
  terminal,
  failure,
  notice,
  boardBusy,
  onBack,
  onRequest,
  onDefault,
  onApproveBuilds,
  onRecheck,
  rechecking,
  tab,
  onTab,
  info,
  dependencies = [],
  depsUnknown = false,
  runtime,
  onEditRegistry,
  registryOverride,
}: MarketDetailProps) {
  const activeTab = tab ?? 'overview';
  const title = marketRowTitle(row, t);
  const facts = marketDetailFacts(row, t, info, runtime, {
    ...(onEditRegistry === undefined ? {} : { onEditRegistry }),
    ...(registryOverride === undefined ? {} : { registryOverride }),
  });
  const version = row.version?.installed;
  const stateText = row.state === 'installed' ? undefined : t(row.stateKey ?? MARKET_STATE_KEY[row.state]);
  const terminalText = terminalTextOf(stateText, terminal, t);
  const hiddenNote = problemCardCarriesNote(row.problem);
  const noteText = row.note === undefined || hiddenNote ? null : t(row.note.key, row.note.params);
  const seat = marketRowSeatOf({ t, row, failure, rechecking });
  const retry =
    seat.kind === 'none' ? undefined : marketRetryRunOf(seat.retry, { onAct: onRequest, onRecheck });
  const idPrefix = `installed-detail-${row.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
  return marketDetailShell({
    rowId: row.id,
    t,
    onBack,
    icon: packageIcon(marketRowKind(row)),
    idPrefix,
    activeTab,
    onTab,
    end: (
      <MarketRowControls
        t={t}
        row={row}
        pending={pending}
        {...(progress === undefined ? {} : { progress })}
        boardBusy={boardBusy}
        onRequest={onRequest}
        onDefault={onDefault}
      />
    ),
    title: marketDetailTitle({
      t,
      title,
      ...(version === undefined ? {} : { version }),
      state:
        row.state === 'installed' ? undefined : (
          <Tag tone={marketToneOf(row)}>{t(row.stateKey ?? MARKET_STATE_KEY[row.state])}</Tag>
        ),
      ...(terminalText === undefined ? {} : { terminal }),
      mark: row['local'],
    }),
    name: row.pkg,
    children: installedDetailPanel({
        t,
        idPrefix,
        tab: activeTab,
        pkg: row.pkg,
        version,
        children: (
          <Fragment>
            {installedDescription(info)}
            {notice === null ? null : <p className={styles.discoverDetailText}>{notice}</p>}
            <MarketRowFailure
              t={t}
              seat={seat.kind === 'failure' ? seat : null}
              onRetry={onRecheck}
              onApprove={onApproveBuilds}
            />
            {seat.kind === 'problem' ? (
              <FailureCard
                t={t}
                model={seat.model}
                extras={seat.model}
                onRecheck={retry ?? onRecheck}
                rechecking={seat.rechecking}
              />
            ) : null}
            {row.hint === undefined ? null : <p className={styles.discoverMuted}>{t(row.hint.key, row.hint.params)}</p>}
            {noteText === null ? null : (
              <p className={row.note?.tone === 'alert' ? styles.discoverError : styles.discoverMuted}>
                {noteText}
              </p>
            )}
            {facts.length === 0 ? null : (
              <section className={styles.discoverSection}>
                <h4 className={styles.discoverSectionTitle}>{t('panels.market.detailSourceTitle')}</h4>
                {detailFacts({ t, facts })}
              </section>
            )}
            {row.kind === 'plugin' || row.kind === 'workbench'
              ? null
              : dependenciesSectionOf(t, row, dependencies, pending, onRequest, depsUnknown)}
          </Fragment>
        ),
    }),
  });
}

function depCopyPromptOf(t: Translate, row: MarketRow, need: DetailDependency): string {
  return t('panels.market.copyAgentPrompt', {
    name: marketRowTitle(row, t),
    why: t('panels.market.whyDepCannotUpdate', { dep: need.name }),
  });
}

function dependenciesSectionOf(
  t: Translate,
  row: MarketRow,
  dependencies: readonly DetailDependency[],
  pending: Pending | null,
  onRequest: (action: MarketRowAction) => void,
  depsUnknown: boolean,
) {
  const emptyKey = depsUnknown ? 'panels.market.detailDepsUnknown' : 'panels.market.detailDepsEmpty';
  return (
    <section className={styles.discoverSection}>
      <h4 className={styles.discoverSectionTitle}>{t('panels.market.detailDepsTitle')}</h4>
      {dependencies.length === 0 ? (
        <p className={styles.discoverMuted}>{t(emptyKey)}</p>
      ) : (
        <ul className={styles.marketListFlat}>
          {dependencies.map((need) => (
            <li key={`${need.kind}:${need.name}`} className={styles.marketRow}>
              <DependencyLine
                t={t}
                kind={DEPENDENCY_ICON_KIND[need.kind]}
                label={need.name}
                version={{
                  ...(need.installed === undefined ? {} : { installed: need.installed }),
                  ...(need.latest === undefined ? {} : { latest: need.latest }),
                }}
                state={DEPENDENCY_STATE[need.status]}
                stateText={
                  need.kind === 'env' && need.status === 'missing'
                    ? t('panels.market.depEnvNotSet')
                    : need.command === undefined && (need.status === 'outdated' || need.status === 'unsatisfied')
                      ? t('panels.market.depCannotUpdate')
                      : undefined
                }
                note={[
                  t(DEPENDENCY_KIND_KEY[need.kind]),
                  ...(need.optional === true ? [t('panels.market.depOptional')] : []),
                ].join(t('panels.market.listSeparator'))}
              />
              <div className={styles.marketEnd}>
                {need.command === undefined && (need.status === 'outdated' || need.status === 'unsatisfied') ? (
                  <CopyAgentButton t={t} prompt={depCopyPromptOf(t, row, need)} />
                ) : (
                  <SharedActions
                    t={t}
                    actions={dependencyRowActions(need)}
                    running={null}
                    locked={pending !== null}
                    onAct={onRequest}
                  />
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
