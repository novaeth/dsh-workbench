import { Fragment, createElement as h, useMemo, useState } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { marketText } from '@dsh-workbench/shared';
import type { DiscoverEntry, DiscoverVersionRow } from '@dsh-workbench/shared/contract/protocol/market-index';
import {
  IconWarningOutlineRegular,
  Tag,
} from '@deepseek-ai/dsh-client-ui-primitives';
import { displayTitleOf, latestVersionOf, publishDateText, sourceFactRowsOf } from './discover-view';
import { DiscoverFacts } from './discover-facts';
import { EntryAction, MarketIcon } from './discover-rows';
import { DiscoverVersions } from './discover-versions';
import { DiscoverDocPanel } from './discover-doc';
import { DetailTabs, detailTabItems, type DetailTab } from '../detail/detail-tabs';
import { MarketDetailTop } from '../../rightbar/market-detail/market-detail-top';
import styles from '../MarketPage.module.css';
import factStyles from './discover-facts.module.css';

export interface DiscoverDetailProps {
  readonly t: Translate;
  readonly locale: string;
  readonly entry: DiscoverEntry;
  readonly market: string;
  readonly onBack: () => void;
  readonly onInstall: (entry: DiscoverEntry, version: DiscoverVersionRow) => void;
  readonly onShowInstalled: (name: string) => void;
}

function FactRow({ kind, children }: { readonly kind: string; readonly children: ReturnType<typeof h> | string }) {
  return (
    <div className={factStyles.discoverFactRow}>
      <span className={factStyles.discoverFactKind}>{kind}</span>
      <span className={factStyles.discoverFactValue}>{children}</span>
    </div>
  );
}

interface OverviewPanelProps {
  readonly t: Translate;
  readonly locale: string;
  readonly entry: DiscoverEntry;
  readonly latest: DiscoverVersionRow | undefined;
  readonly market: string;
  readonly onInstall: (entry: DiscoverEntry, version: DiscoverVersionRow) => void;
}

function OverviewPanel({ t, locale, entry, latest, market, onInstall }: OverviewPanelProps) {
  const description = marketText(entry.description, locale);
  const date = publishDateText(latest?.publishTimestamp, locale, 'long');
  const rows = latest === undefined ? [] : sourceFactRowsOf(entry.name, latest);
  return (
    <>
      {description === '' ? null : <p className={styles.discoverDetailText}>{description}</p>}
      {latest?.compat === 'incompatible' ? (
        <p className={styles.discoverNotice} role="note">
          <IconWarningOutlineRegular size={14} aria-hidden="true" />
          <span>
            {t('panels.discover.badShellDetail', {
              peer: latest.peer ?? '',
              current: latest.engines?.dsh ?? '',
            })}
          </span>
        </p>
      ) : null}
      <section className={styles.discoverSection}>
        <h4 className={styles.discoverSectionTitle}>{t('panels.discover.detailSource')}</h4>
        <div className={styles.discoverFacts}>
          <FactRow kind={t('panels.discover.factAuthor')}>
            {entry.author === undefined || entry.author === ''
              ? t('panels.discover.authorUnknown')
              : entry.author}
          </FactRow>
          {entry.homepage === undefined ? null : (
            <FactRow kind={t('panels.discover.factHomepage')}>
              <a className={styles.discoverLink} href={entry.homepage} target="_blank" rel="noopener noreferrer">
                {entry.homepage}
              </a>
            </FactRow>
          )}
          <DiscoverFacts t={t} rows={rows} />
          {latest === undefined ? null : <FactRow kind={t('panels.discover.factPublished')}>{date}</FactRow>}
          {entry.category === undefined ? null : (
            <FactRow kind={t('panels.discover.factCategory')}>{entry.category}</FactRow>
          )}
          {entry.labels.length === 0 ? null : (
            <FactRow kind={t('panels.discover.factLabels')}>
              <span className={styles.discoverTags}>
                {entry.labels.map((label) => (
                  <Tag key={label}>{label}</Tag>
                ))}
              </span>
            </FactRow>
          )}
          <FactRow kind={t('panels.discover.factMarket')}>{market}</FactRow>
        </div>
      </section>
      {entry.versions.length === 0 ? null : (
        <section className={styles.discoverSection}>
          <h4 className={styles.discoverSectionTitle}>{t('panels.discover.detailVersions')}</h4>
          <DiscoverVersions
            t={t}
            locale={locale}
            entry={entry}
            onInstall={onInstall}
          />
        </section>
      )}
    </>
  );
}

export function DiscoverDetail(props: DiscoverDetailProps) {
  const { t, locale, entry } = props;
  const [tab, setTab] = useState<DetailTab>('overview');
  const title = displayTitleOf(entry, locale);
  const latest = latestVersionOf(entry);
  const idPrefix = `market-detail-${entry.name.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
  const tabItems = useMemo(
    () =>
      detailTabItems(idPrefix, {
        overview: t('panels.discover.tabOverview'),
        readme: t('panels.discover.tabReadme'),
        changelog: t('panels.discover.tabChangelog'),
      }),
    [idPrefix, t],
  );
  return (
    <div className={styles.discoverDetail} data-market-detail={entry.name}>
      <MarketDetailTop
        t={t}
        onBack={props.onBack}
        backLabelKey="panels.discover.detailBack"
        icon={<MarketIcon src={entry.icon} />}
        end={
          latest === undefined ? undefined : (
            <div className={styles.marketDetailEnd}>
              <EntryAction
                t={t}
                entry={entry}
                title={title}
                onInstall={props.onInstall}
                onShowInstalled={props.onShowInstalled}
              />
            </div>
          )
        }
        tabs={<DetailTabs items={tabItems} value={tab} onChange={setTab} label={t('panels.discover.detailTabs')} />}
      >
        <div className={styles.discoverMain}>
          <div className={styles.discoverTitleRow}>
            <h3 className={styles.discoverDetailTitle}>{title}</h3>
            {latest === undefined ? null : <Tag tone="neutral">{latest.version}</Tag>}
          </div>
          {title === entry.name ? null : <span className={styles.discoverMeta}>{entry.name}</span>}
        </div>
      </MarketDetailTop>
      {tab === 'overview' ? (
        <div
          className={styles.discoverDetailPanel}
          id={`${idPrefix}-panel-overview`}
          role="tabpanel"
          aria-labelledby={`${idPrefix}-tab-overview`}
        >
          <OverviewPanel
            t={t}
            locale={locale}
            entry={entry}
            latest={latest}
            market={props.market}
            onInstall={props.onInstall}
          />
        </div>
      ) : null}
      {tab === 'overview' || latest === undefined ? null : (
        <div
          className={styles.discoverDetailPanel}
          id={`${idPrefix}-panel-${tab}`}
          role="tabpanel"
          aria-labelledby={`${idPrefix}-tab-${tab}`}
        >
          <DiscoverDocPanel
            key={`${latest.version}:${tab}`}
            t={t}
            name={entry.name}
            version={latest.version}
            kind={tab}
          />
        </div>
      )}
    </div>
  );
}
