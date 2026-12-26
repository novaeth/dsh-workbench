import { createElement as h } from 'react';
import type { Translate, WorkspaceView } from '@dsh-workbench/shared';

import { IconEllipsisOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import { displayNameOf } from '../workspace-state/workspace-name';
import styles from './ProjectSwitcher.module.css';

export interface WorkspaceMenuOpen {
  readonly point: { readonly x: number; readonly y: number };
  readonly align: 'start' | 'end';
  readonly mode: 'toggle' | 'open';
}

export interface WorkspaceRowActionProps {
  readonly workspace: WorkspaceView;
  readonly t: Translate;
  readonly menuOpen: boolean;
  readonly onMenu: (open: WorkspaceMenuOpen) => void;
}

export function WorkspaceRowAction({ workspace, t, menuOpen, onMenu }: WorkspaceRowActionProps) {
  return (
    <button
      type="button"
      className={styles.rowAction}
      aria-label={t('project.menu.row', { name: displayNameOf(workspace, t('project.group.defaultWorkspace')).dir })}
      aria-haspopup="menu"
      aria-expanded={menuOpen}
      data-workspace-menu-trigger=""
      data-context-menu-trigger=""
      onClick={(event) => {
        event.stopPropagation();
        event.currentTarget.focus({ preventScroll: true });
        const rect = event.currentTarget.getBoundingClientRect();
        onMenu({ point: { x: rect.right, y: rect.bottom }, align: 'end', mode: 'toggle' });
      }}
    >
      <IconEllipsisOutlineRegular size={16} />
    </button>
  );
}
