import { Fragment, createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { marketText } from '@dsh-workbench/shared';
import type { DiscoverEntry, DiscoverVersionRow } from '@dsh-workbench/shared/contract/protocol/market-index';
import {
  IconWarningOutlineRegular,
  Tag,
} from '@deepseek-ai/dsh-client-ui-primitives';
import { displayTitleOf, latestVersionOf, offerOf, publishDateText, sourceFactRowsOf } from './discover-view';
import { DiscoverFacts } from './discover-facts';
import { EntryAction, MarketIcon } from './discover-rows';
import { DiscoverVersions } from './discover-versions';
import { DetailShell, useDetailTab } from '../detail/detail-shell';
import { FactRow } from '../fact-rows';
import { marketDetailTitle } from '../../rightbar/market-detail/market-detail-title';
import styles from '../market-shared.module.css';
import factStyles from '../fact-rows.module.css';

export interface DiscoverDetailProps {
  readonly t: Translate;
  readonly locale: string;
  readonly entry: DiscoverEntry;
  readonly market: string;
  readonly onBack: () => void;
  readonly onInstall: (entry: DiscoverEntry, version: DiscoverVersionRow) => void;
  readonly onShowInstalled: (name: string) => void;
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
  const offer = latest === undefined ? undefined : offerOf(entry, latest, latest);
  return (
    <>
      {description === '' ? null : <p className={styles.discoverDetailText}>{description}</p>}
      {offer?.blocked === 'incompatible' ? (
        <p className={styles.discoverNotice} role="note">
          <IconWarningOutlineRegular size={14} aria-hidden="true" />
          <span>
            {t('panels.discover.badShellDetail', {
              peer: latest?.peer ?? '',
              current: latest?.engines?.dsh ?? '',
            })}
          </span>
        </p>
      ) : null}
      <section className={styles.discoverSection}>
        <h4 className={styles.discoverSectionTitle}>{t('panels.discover.detailSource')}</h4>
        <div className={styles.discoverFacts}>
          <FactRow label={t('panels.discover.factAuthor')}>
            {entry.author === undefined || entry.author === ''
              ? t('panels.discover.authorUnknown')
              : entry.author}
          </FactRow>
          {entry.homepage === undefined ? null : (
            <FactRow label={t('panels.discover.factHomepage')}>
              <a className={factStyles.discoverLink} href={entry.homepage} target="_blank" rel="noopener noreferrer">
                {entry.homepage}
              </a>
            </FactRow>
          )}
          <DiscoverFacts t={t} rows={rows} />
          {latest === undefined ? null : <FactRow label={t('panels.discover.factPublished')}>{date}</FactRow>}
          {entry.category === undefined ? null : (
            <FactRow label={t('panels.discover.factCategory')}>{entry.category}</FactRow>
          )}
          {entry.labels.length === 0 ? null : (
            <FactRow label={t('panels.discover.factLabels')}>
              <span className={factStyles.discoverTags}>
                {entry.labels.map((label) => (
                  <Tag key={label}>{label}</Tag>
                ))}
              </span>
            </FactRow>
          )}
          <FactRow label={t('panels.discover.factMarket')}>{market}</FactRow>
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
  const [tab, setTab] = useDetailTab();
  const title = displayTitleOf(entry, locale);
  const latest = latestVersionOf(entry);
  return (
    <DetailShell
      rowId={entry.name}
      t={t}
      onBack={props.onBack}
      backLabelKey="panels.discover.detailBack"
      icon={<MarketIcon src={entry.icon} />}
      end={
        latest === undefined ? undefined : (
          <EntryAction
            t={t}
            entry={entry}
            title={title}
            onInstall={props.onInstall}
            onShowInstalled={props.onShowInstalled}
          />
        )
      }
      tab={tab}
      onTab={setTab}
      variant="discover"
      title={
        <>
          {marketDetailTitle({
            t,
            title,
            ...(latest === undefined ? {} : { version: latest.version }),
          })}
          {title === entry.name ? null : <span className={styles.discoverMeta}>{entry.name}</span>}
        </>
      }
      pkg={entry.name}
      version={latest?.version}
      overview={
        <OverviewPanel
          t={t}
          locale={locale}
          entry={entry}
          latest={latest}
          market={props.market}
          onInstall={props.onInstall}
        />
      }
    />
  );
}
