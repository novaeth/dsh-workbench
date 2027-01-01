import { Fragment, createElement as h, useEffect, useState } from 'react';
import { cx, type DshShortcutEntry, type RenderSlot, type Translate } from '@dsh-workbench/shared';

import { IconBrandMark } from '@dsh-workbench/shared';
import { IconPanelLeftOutlineRegular, isDarwinDesktop } from '@deepseek-ai/dsh-client-ui-primitives';
import { Tip } from '@/shared/components/Tip';
import type { WorkspaceAttention } from '@/modules/sessions';
import styles from './SidebarHeader.module.css';

export interface SidebarHeaderProps {
  readonly collapsed: boolean;
  readonly wide: boolean;
  readonly attention: WorkspaceAttention | null;
  readonly t: Translate;
  readonly toggleShortcut?: DshShortcutEntry;
  readonly renderSlot: RenderSlot;
  readonly onToggle: () => void;
  readonly onSelectPanel: (panelId: string | null) => void;
}

function useDarwinDesktop(): boolean {
  const [darwin, setDarwin] = useState(() => isDarwinDesktop());
  useEffect(() => {
    const sync = (): void => setDarwin(isDarwinDesktop());
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true });
    return () => observer.disconnect();
  }, []);
  return darwin;
}

export function SidebarHeader(props: SidebarHeaderProps) {
  const { collapsed, wide, attention, t, renderSlot } = props;
  const darwin = useDarwinDesktop();

  const identity = (
    <span className={styles.brandIdentity}>
      <span className={styles.brandMark}>
        {renderSlot('sidebar.brand.mark', { size: 24 }, { fallback: <IconBrandMark size={24} /> })}
      </span>
      <span className={styles.brandName}>
        {renderSlot('sidebar.brand.name', {}, { fallback: t('brand.name') })}
      </span>
    </span>
  );

  const toggleLabel = t(collapsed ? 'toggle.open' : 'toggle.collapse');
  const toggle = (
    <Tip label={toggleLabel} shortcutKeys={props.toggleShortcut?.keys}>
      <button
        type="button"
        className={cx('wb-iconButton', styles.toggle)}
        aria-label={toggleLabel}
        aria-keyshortcuts={props.toggleShortcut?.aria}
        onClick={props.onToggle}
      >
        {!wide ? (
          <span className={styles.railMark} aria-hidden="true">
            {renderSlot('sidebar.brand.mark', { size: 24 }, { fallback: <IconBrandMark size={24} /> })}
          </span>
        ) : null}
        <span className={styles.panelIcon}>
          <IconPanelLeftOutlineRegular size={wide ? 16 : 18} />
        </span>
        {!wide ? renderSlot('sidebar.toggle.badge', { attention }) : null}
      </button>
    </Tip>
  );

  return (
    <>
      {darwin ? (
        <div className={styles.topStrip} data-window-drag>
          {toggle}
        </div>
      ) : null}
      <div className={styles.logoRow} data-window-drag>
        {wide ? (
          darwin ? (
            <span className={styles.brand}>{identity}</span>
          ) : (
            <Tip label={t('panel.conversation')}>
              <button
                type="button"
                className={styles.brand}
                onClick={() => props.onSelectPanel(null)}
              >
                {identity}
              </button>
            </Tip>
          )
        ) : null}
        {!darwin ? toggle : null}
      </div>
    </>
  );
}
