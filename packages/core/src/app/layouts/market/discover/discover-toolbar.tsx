import { createElement as h, useEffect, useState } from 'react';
import { marketSourceOf, type Translate } from '@dsh-workbench/shared';
import { StaleMark } from '@/shared/components/StaleMark';
import {
  Button,
  IconChevronDownOutlineRegular,
  IconRefreshOutlineRegular,
  IconSlidersTwoOutlineRegular,
  Menu,
  StateDot,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives';
import { DiscoverCategories } from './discover-categories';
import { DiscoverSearch } from './discover-search';
import type { DiscoverSort } from './discover-view';
import { sourceLabelsOf } from './discover-view';
import type { DiscoverController } from './use-discover';
import styles from '../MarketPage.module.css';

export interface DiscoverToolbarProps {
  readonly d: DiscoverController;
  readonly t: Translate;
  readonly readStale: boolean;
}

const TEXT_DELAY_MS = 250;

export function DiscoverToolbar(props: DiscoverToolbarProps) {
  const { t, d } = props;
  const { query, setQuery } = d;
  const [text, setText] = useState(query);
  const [open, setOpen] = useState<'market' | 'filter' | 'sort' | null>(null);
  const selectedSource = marketSourceOf({ sources: d.sources, selected: d.selected });
  const sourceLabels = sourceLabelsOf(d.sources);
  const market = selectedSource === undefined ? '' : (sourceLabels.get(selectedSource.id) ?? selectedSource.label);
  const sortName = t(
    d.sort === 'default' ? 'panels.discover.sortDefault' : 'panels.discover.sortPublished',
  );

  useEffect(() => {
    if (text === query) return undefined;
    const timer = setTimeout(() => setQuery(text), TEXT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text, query, setQuery]);

  return (
    <div className={styles.discoverBar}>
      <div className={styles.discoverTools}>
        <Menu
          className={styles.discoverMarket}
          open={open === 'market'}
          onClose={() => setOpen(null)}
          portal
          autoFocus
          selectedId={d.selected ?? undefined}
          items={d.sources.map((source) => ({ id: source.id, label: sourceLabels.get(source.id) ?? source.label }))}
          footer={[
            {
              id: 'manage',
              label: t('panels.discover.manageSources'),
              icon: <IconSlidersTwoOutlineRegular size={14} />,
            },
          ]}
          onSelect={(id) => {
            setOpen(null);
            if (id === 'manage') (() => d.setManageOpen(true))();
            else d.selectSource(id);
          }}
          anchor={
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className={styles.discoverMarketButton}
              aria-haspopup="menu"
              aria-expanded={open === 'market'}
              aria-label={t('panels.discover.marketMenu', { market })}
              onClick={() => setOpen(open === 'market' ? null : 'market')}
            >
              <span className={styles.discoverMarketName}>{market}</span>
              <IconChevronDownOutlineRegular size={12} aria-hidden="true" />
            </Button>
          }
        />
        <DiscoverSearch t={t} value={text} disabled={d.loading} onChange={setText} />
        {d.labels.length === 0 ? null : (
          <Menu
            className={styles.discoverLabels}
            open={open === 'filter'}
            onClose={() => setOpen(null)}
            portal
            autoFocus
            align="end"
            selectedIds={[...d.selectedLabels]}
            items={d.labels.map((label) => ({ id: label, label }))}
            onSelect={d.toggleLabel}
            anchor={
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-haspopup="menu"
                aria-expanded={open === 'filter'}
                icon={<IconSlidersTwoOutlineRegular size={13} />}
                onClick={() => setOpen(open === 'filter' ? null : 'filter')}
              >
                {d.selectedLabels.length === 0
                  ? t('panels.discover.labelsMenu')
                  : t('panels.discover.labelsCount', { count: String(d.selectedLabels.length) })}
              </Button>
            }
          />
        )}
        <Menu
          className={styles.discoverSort}
          open={open === 'sort'}
          onClose={() => setOpen(null)}
          portal
          autoFocus
          align="end"
          selectedId={d.sort}
          items={[
            { id: 'default', label: t('panels.discover.sortDefault') },
            { id: 'published', label: t('panels.discover.sortPublished') },
          ]}
          onSelect={(id) => {
            setOpen(null);
            d.setSort(id as DiscoverSort);
          }}
          anchor={
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-haspopup="menu"
              aria-expanded={open === 'sort'}
              disabled={d.loading}
              onClick={() => setOpen(open === 'sort' ? null : 'sort')}
            >
              {t('panels.discover.sortWith', { label: sortName })}
              <IconChevronDownOutlineRegular size={12} aria-hidden="true" />
            </Button>
          }
        />
        {props.readStale ? (
          <StaleMark label={t('panels.refreshFailed')} disabled={d.loading} onRetry={d.reload} />
        ) : null}
        <Tooltip label={t('panels.discover.refresh')} side="bottom" portal delayMs={500} focusDelayMs={500}>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className={styles.discoverRefresh}
            aria-label={t('panels.discover.refresh')}
            disabled={d.loading}
            onClick={d.reload}
            icon={d.loading ? <StateDot state="ongoing" /> : <IconRefreshOutlineRegular size={14} />}
          />
        </Tooltip>
      </div>
      <DiscoverCategories
        t={t}
        categories={d.categories}
        category={d.category}
        onCategory={d.setCategory}
      />
    </div>
  );
}
