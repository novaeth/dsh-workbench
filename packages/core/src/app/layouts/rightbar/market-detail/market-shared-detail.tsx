import { Fragment, createElement as h, useState } from 'react';
import { toneOfShared } from '../market-rows/market-level';
import type { Translate } from '@dsh-workbench/shared';
import { Tag } from '@deepseek-ai/dsh-client-ui-primitives';
import type { MarketFailure, MarketRowAction } from '../market-rows/market-row-types';
import { sharedActions, type SharedRow } from '../market-rows/market-rows';
import { sharedStateTextOf } from '../market-rows/market-row-state';
import { packageIcon, sharedRowKind } from '../market-rows/market-row-icon';
import { MarketRowFailure } from '../market-sections/market-section';
import { marketApprovalOf, marketFailureSeatOf } from '../failure/market-failure-seat';
import { failureForId } from '../failure/market-failure-pick';
import { SharedActions } from '../shell/shared-actions';
import { sharedDetailFacts } from './market-detail-facts';
import type { Pending } from '../market-rows/market-pending-rows';
import { targetIdOfId } from '../market-state/market-target';
import type { MarketDisplayState } from '../market-rows/market-display';
import { marketDetailTitle } from './market-detail-title';
import { detailFacts } from '../../market/detail/detail-facts';
import {
  installedDescription,
  installedDetailPanel,
  marketDetailShell,
  type InstalledDetailCommonProps,
} from './installed-detail-parts';
import type { DetailTab } from '../../market/detail/detail-tabs';
import { useInstalledInfo } from '../../market/market/use-installed-info';
import styles from '../../market/MarketPage.module.css';
import type {
  MarketActionsView,
  MarketDetailView,
  MarketDisplayView,
} from '../market-sections/market-view-state';


export interface SharedDetailProps extends InstalledDetailCommonProps {
  readonly t: Translate;
  readonly row: SharedRow;
  readonly display?: MarketDisplayState | undefined;
  readonly pending: Pending | null;
  readonly failure: MarketFailure | null;
  readonly onBack: () => void;
  readonly onAct: (action: MarketRowAction) => void;
  readonly onApproveBuilds?: (() => void) | undefined;
}

export function sharedPackageOf(row: SharedRow): string | undefined {
  const text = row.source?.kind === 'npm' ? row.source.text : row.label;
  return text.trim() === '' ? undefined : text.trim();
}

export function SharedDetail({
  t,
  row,
  display,
  pending,
  failure,
  onBack,
  onAct,
  onApproveBuilds,
  onRecheck,
  rechecking,
  tab,
  onTab,
  info,
}: SharedDetailProps) {
  const activeTab = tab ?? 'overview';
  const running = pending !== null && pending.id === row.id ? pending : null;
  const target = targetIdOfId(row.id);
  const progress = display?.progress.get(target);
  const terminal = display?.terminal.get(target);
  const locked = pending !== null || progress !== undefined;
  const actions = sharedActions(row);
  const version = row.version?.installed ?? row.version?.latest;
  const pkg = sharedPackageOf(row);
  const facts = sharedDetailFacts(row, t, info);
  const failureSeat = failure === null ? null : marketFailureSeatOf({ t, failure, rechecking });
  const idPrefix = `shared-detail-${row.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
  return marketDetailShell({
    rowId: row.id,
    t,
    onBack,
    icon: packageIcon(sharedRowKind(row)),
    idPrefix,
    activeTab,
    onTab,
    labelKey: 'panels.market.detailSharedTabs',
    end: (
      <SharedActions
        t={t}
        actions={actions}
        running={running}
        {...(progress === undefined ? {} : { progress })}
        locked={locked}
        onAct={onAct}
      />
    ),
    title: marketDetailTitle({
      t,
      title: row.label,
      ...(version === undefined ? {} : { version }),
      state:
        row.state === 'installed' ? undefined : (
          <Tag tone={toneOfShared(row.state)}>{sharedStateTextOf(row.state, t)}</Tag>
        ),
      ...(terminal === undefined ? {} : { terminal }),
    }),
    children: installedDetailPanel({
        t,
        idPrefix,
        tab: activeTab,
        pkg,
        version,
        children: (
          <Fragment>
            {installedDescription(info)}
            <MarketRowFailure
              t={t}
              seat={failureSeat}
              onRetry={onRecheck}
              onApprove={onApproveBuilds}
            />
            <section className={styles.discoverSection}>
              <h4 className={styles.discoverSectionTitle}>{t('panels.market.detailSharedTitle')}</h4>
              {detailFacts({ t, facts })}
            </section>
          </Fragment>
        ),
    }),
  });
}

export interface SharedDetailPageProps {
  readonly t: Translate;
  readonly row: SharedRow;
  readonly detail: MarketDetailView;
  readonly display: MarketDisplayView;
  readonly actions: MarketActionsView;
}

export function SharedDetailPage({ t, row, detail, display, actions }: SharedDetailPageProps) {
  const [tab, setTab] = useState<DetailTab>('overview');
  const info = useInstalledInfo(sharedPackageOf(row));
  const { display: displayState, pending, failed } = display;
  const { onBack } = detail;
  const { act, onRecheck, rechecking } = actions;
  const failure = failureForId(displayState, failed, row.id);
  const onApproveBuilds = (): void => {
    const approval = marketApprovalOf(failure);
    if (approval !== null) {
      void act(row.id, approval.action, { approvedBuilds: approval.approvedBuilds });
    }
  };
  return (
    <SharedDetail
      t={t}
      row={row}
      display={displayState}
      pending={pending}
      failure={failure}
      onBack={onBack}
      onAct={(action) => void act(row.id, action)}
      onApproveBuilds={onApproveBuilds}
      onRecheck={onRecheck}
      rechecking={rechecking}
      tab={tab}
      onTab={setTab}
      info={info}
    />
  );
}
