import { Fragment, createElement as h } from 'react';
import type { DshShortcutEntry, ReactNode, RenderSlot, Translate } from '@dsh-workbench/shared';
import { cx } from '@dsh-workbench/shared';
import { Tip } from '@/shared/components/Tip';

import { IconNewChatOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';

import { SessionSearch } from '../session/SessionSearch';
import type { SidebarSearch } from '../session/use-sidebar-search';
import styles from './WorkspaceSection.module.css';

function NewSessionButton({
  t,
  newShortcut,
  onNewSession,
  hidden,
  wide,
  renderSlot,
}: {
  readonly t: Translate;
  readonly newShortcut?: DshShortcutEntry;
  readonly onNewSession: () => void;
  readonly hidden?: boolean;
  readonly wide: boolean;
  readonly renderSlot: RenderSlot;
}) {
  return renderSlot('sidebar.session.action', { wide }, { children: (
    <Tip label={t('session.new.label')} shortcutKeys={newShortcut?.keys}>
      <button
        type="button"
        className={cx('wb-iconButton', styles.newSession, hidden === true && styles.newSessionHidden)}
        aria-label={t('session.new')}
        aria-keyshortcuts={newShortcut?.aria}
        onClick={onNewSession}
      >
        <IconNewChatOutlineRegular size={16} />
      </button>
    </Tip>
  ) });
}

export interface WorkspaceSectionProps {
  readonly t: Translate;
  readonly wide: boolean;
  readonly onNewSession: () => void;
  readonly search: SidebarSearch;
  readonly renderSlot: RenderSlot;
  readonly canCreateSession: boolean;
  readonly loading?: boolean | undefined;
  readonly newShortcut?: DshShortcutEntry;
  readonly busy: boolean;
  readonly addWorkspace: (path: string) => Promise<boolean>;
  readonly switcher: ReactNode;
}

export function WorkspaceSection({ t, wide, onNewSession, search, renderSlot, canCreateSession, loading = false, newShortcut, busy, addWorkspace, switcher }: WorkspaceSectionProps) {
  if (!wide) {
    return (
      <>
        <div className="wb-wsSection">
          <div className="wb-sectionHeader">
            {canCreateSession && !loading ? (
              <NewSessionButton
                t={t}
                newShortcut={newShortcut}
                onNewSession={onNewSession}
                wide={wide}
                renderSlot={renderSlot}
              />
            ) : null}
          </div>
        </div>
        {switcher}
      </>
    );
  }
  return (
    <div className="wb-wsSection">
      <div className={cx(styles.bar, !loading && search.open && styles.barOpen)}>
        <div className={cx(styles.switcher, !loading && search.open && styles.switcherHidden)}>
          {switcher}
        </div>
        <div className={cx(styles.actions, !loading && search.open && styles.actionsOpen)}>
          {loading ? null : (
            <SessionSearch
              open={search.open}
              query={search.query}
              onOpen={search.onOpen}
              onClose={search.onClose}
              onChange={search.onChange}
              t={t}
            />
          )}
          {canCreateSession && !loading ? (
            <NewSessionButton
              t={t}
              newShortcut={newShortcut}
              onNewSession={onNewSession}
              hidden={search.open}
              wide={wide}
              renderSlot={renderSlot}
            />
          ) : null}
          {renderSlot('sidebar.workspaces.header.action', { busy, addWorkspace })}
        </div>
      </div>
    </div>
  );
}
