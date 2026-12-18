import { createElement as h } from 'react';
import type { Translate, WorkspaceView } from '@dsh-workbench/shared';

import { IconEllipsisOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import type { WorkspaceMenuOpen } from './WorkspaceRowMenu';
import { displayNameOf } from '../workspace-state/workspace-name';
import styles from './ProjectSwitcher.module.css';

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
      aria-label={t('project.menu.row', { name: displayNameOf(workspace).dir })}
      aria-haspopup="menu"
      aria-expanded={menuOpen}
      data-workspace-menu-trigger=""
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
