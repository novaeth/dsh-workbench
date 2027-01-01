import { createElement as h, useEffect, useState } from 'react';
import { systemTimers, marketSourceOf, type Translate } from '@dsh-workbench/shared';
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
import type { DiscoverQueryFace, DiscoverSourcesFace } from '../discover-faces';
import styles from '../market-shared.module.css';

export interface DiscoverToolbarProps {
  readonly query: DiscoverQueryFace;
  readonly sources: DiscoverSourcesFace;
  readonly t: Translate;
  readonly readStale: boolean;
}

const TEXT_DELAY_MS = 250;

export function DiscoverToolbar(props: DiscoverToolbarProps) {
  const { t, query: view, sources } = props;
  const { query, setQuery } = view;
  const [text, setText] = useState(query);
  const [open, setOpen] = useState<'market' | 'filter' | 'sort' | null>(null);
  const selectedSource = marketSourceOf({ sources: sources.sources, selected: sources.selected });
  const sourceLabels = sourceLabelsOf(sources.sources);
  const marketName = selectedSource === undefined ? '' : (sourceLabels.get(selectedSource.id) ?? selectedSource.label);
  const sortName = t(
    view.sort === 'default' ? 'panels.discover.sortDefault' : 'panels.discover.sortPublished',
  );

  useEffect(() => {
    if (text === query) return undefined;
    const timer = systemTimers.setTimeout(() => setQuery(text), TEXT_DELAY_MS);
    return () => systemTimers.clearTimeout(timer);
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
          selectedId={sources.selected ?? undefined}
          items={sources.sources.map((source) => ({ id: source.id, label: sourceLabels.get(source.id) ?? source.label }))}
          footer={[
            {
              id: 'manage',
              label: t('panels.discover.manageSources'),
              icon: <IconSlidersTwoOutlineRegular size={14} />,
            },
          ]}
          onSelect={(id) => {
            setOpen(null);
            if (id === 'manage') (() => sources.setManageOpen(true))();
            else sources.selectSource(id);
          }}
          anchor={
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className={styles.discoverMarketButton}
              aria-haspopup="menu"
              aria-expanded={open === 'market'}
              aria-label={t('panels.discover.marketMenu', { market: marketName })}
              onClick={() => setOpen(open === 'market' ? null : 'market')}
            >
              <span className={styles.discoverMarketName}>{marketName}</span>
              <IconChevronDownOutlineRegular size={12} aria-hidden="true" />
            </Button>
          }
        />
        <DiscoverSearch t={t} value={text} disabled={view.loading} onChange={setText} />
        {view.labels.length === 0 ? null : (
          <Menu
            className={styles.discoverLabels}
            open={open === 'filter'}
            onClose={() => setOpen(null)}
            portal
            autoFocus
            align="end"
            selectedIds={[...view.selectedLabels]}
            items={view.labels.map((label) => ({ id: label, label }))}
            onSelect={view.toggleLabel}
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
                {view.selectedLabels.length === 0
                  ? t('panels.discover.labelsMenu')
                  : t('panels.discover.labelsCount', { count: String(view.selectedLabels.length) })}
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
          selectedId={view.sort}
          items={[
            { id: 'default', label: t('panels.discover.sortDefault') },
            { id: 'published', label: t('panels.discover.sortPublished') },
          ]}
          onSelect={(id) => {
            setOpen(null);
            view.setSort(id as DiscoverSort);
          }}
          anchor={
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-haspopup="menu"
              aria-expanded={open === 'sort'}
              disabled={view.loading}
              onClick={() => setOpen(open === 'sort' ? null : 'sort')}
            >
              {t('panels.discover.sortWith', { label: sortName })}
              <IconChevronDownOutlineRegular size={12} aria-hidden="true" />
            </Button>
          }
        />
        {props.readStale ? (
          <StaleMark label={t('panels.refreshFailed')} disabled={view.loading} onRetry={view.reload} />
        ) : null}
        <Tooltip label={t('panels.discover.refresh')} side="bottom" portal delayMs={500} focusDelayMs={500}>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className={styles.discoverRefresh}
            aria-label={t('panels.discover.refresh')}
            disabled={view.loading}
            onClick={view.reload}
            icon={view.loading ? <StateDot state="ongoing" /> : <IconRefreshOutlineRegular size={14} />}
          />
        </Tooltip>
      </div>
      <DiscoverCategories
        t={t}
        categories={view.categories}
        category={view.category}
        onCategory={view.setCategory}
      />
    </div>
  );
}
