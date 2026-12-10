import { createElement as h, useRef, useSyncExternalStore } from 'react';
import type { PanelEntry, ReactNode, RenderFactorySlot, RenderSlot, Translate } from '@dsh-workbench/shared';
import { focusWithoutRing, IconPinFillRegular, StateDot, Tag } from '@deepseek-ai/dsh-client-ui-primitives';

import { panelRowName, usePanelHint } from '@/app/layouts/panel-hint';
import { cx } from '@dsh-workbench/shared';
import { Tip } from '@/shared/components/Tip';
import { canUnpinPanel, FIXED_PANEL_ID, isPanelShown } from './panel-pins';
import { panelPinsStore } from './panel-pins-store';
import { PanelMoreMenu } from './PanelMoreMenu';
import styles from './PanelNav.module.css';

export interface PanelRowProps {
  id: string | null;
  label: string;
  active: boolean;
  wide: boolean;
  canUnpin: boolean;
  unpinLabel: string;
  unpinTooltip: string;
  onSelect: (id: string | null) => void;
  onUnpin: () => void;
  fallbackGlyph?: ReactNode;
  renderEntry?: (id: string, active: boolean, wide: boolean) => ReactNode;
  t: Translate;
}

export function PanelRow({
  id,
  label,
  active,
  wide,
  canUnpin,
  unpinLabel,
  unpinTooltip,
  onSelect,
  onUnpin,
  fallbackGlyph,
  renderEntry,
  t,
}: PanelRowProps) {
  const glyph =
    fallbackGlyph ?? (id !== null && renderEntry !== undefined ? renderEntry(id, active, wide) : null);
  const hint = usePanelHint(id);
  const name = panelRowName(label, hint, t);

  const row = (
    <button
      type="button"
      className={cx('wb-panelRow', wide && canUnpin && styles.row, active && 'wb-panelActive')}
      aria-current={active ? 'page' : undefined}
      aria-label={name}
      onClick={() => onSelect(id)}
    >
      <span className="wb-panelGlyph" aria-hidden="true">
        {glyph}
        {hint !== null && !wide ? (
          <span className="wb-panelDot">
            <StateDot state={hint.tone === 'danger' ? 'error' : 'warning'} size={8} />
          </span>
        ) : null}
      </span>
      {wide ? <span className="wb-panelTitle">{label}</span> : null}
      {hint === null || !wide ? null : (
        <Tag tone={hint.tone} className={cx('wb-panelTag', styles.tag)}>
          {t(hint.labelKey, hint.params ?? {})}
        </Tag>
      )}
    </button>
  );

  if (!wide || !canUnpin) return row;

  return (
    <div className={styles.entry}>
      {row}
      <Tip label={unpinTooltip} delayMs={500}>
        <button type="button" className={styles.unpin} aria-label={unpinLabel} onClick={onUnpin}>
          <IconPinFillRegular size={14} />
        </button>
      </Tip>
    </div>
  );
}

function panelLabel(entry: PanelEntry): string {
  return typeof entry.label === 'function' ? entry.label() : entry.label;
}

export interface PanelListProps {
  entries: readonly PanelEntry[];
  hasActions: boolean;
  activePanelId: string | null;
  wide: boolean;
  onSelect: (id: string | null) => void;
  renderSlot: RenderSlot;
  renderFactorySlot: RenderFactorySlot;
  t: Translate;
}

export function PanelList({
  entries,
  hasActions,
  activePanelId,
  wide,
  onSelect,
  renderSlot,
  renderFactorySlot,
  t,
}: PanelListProps) {
  const unpinned = useSyncExternalStore(panelPinsStore.subscribe, panelPinsStore.getSnapshot);
  const nav = useRef<HTMLElement | null>(null);
  const shown = entries.filter((entry) => isPanelShown(entry.id, unpinned, hasActions));
  const more = entries
    .filter((entry) => entry.id !== FIXED_PANEL_ID)
    .map((entry) => ({
      id: entry.id,
      label: panelLabel(entry),
      pinned: !unpinned.includes(entry.id),
      active: activePanelId === entry.id,
    }));
  const setPinned = (panelId: string, pinned: boolean): void => {
    panelPinsStore.setPinned(panelId, pinned);
    if (pinned) return;
    const moreButton = nav.current?.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]');
    if (moreButton !== null && moreButton !== undefined) focusWithoutRing(moreButton);
  };

  return (
    <nav ref={nav} className="wb-panelList" aria-label={t('panels.label')}>
      {shown.map((entry) => (
        <PanelRow
          key={entry.id}
          id={entry.id}
          label={panelLabel(entry)}
          active={activePanelId === entry.id}
          wide={wide}
          canUnpin={canUnpinPanel(entry.id, hasActions)}
          unpinLabel={t('panels.unpin', { name: panelLabel(entry) })}
          unpinTooltip={t('panels.unpinTooltip')}
          onSelect={onSelect}
          onUnpin={() => setPinned(entry.id, false)}
          t={t}
          renderEntry={(id, active, isWide) =>
            renderFactorySlot('sidebar.panel.icon', { id, size: isWide ? 16 : 18, active })
          }
        />
      ))}
      {hasActions ? (
        <PanelMoreMenu
          wide={wide}
          label={t('panels.more')}
          entries={more}
          onOpen={onSelect}
          onPinnedChange={setPinned}
          renderActions={(owner) => renderSlot('sidebar.panellist.actions', { ...owner })}
        />
      ) : null}
    </nav>
  );
}
