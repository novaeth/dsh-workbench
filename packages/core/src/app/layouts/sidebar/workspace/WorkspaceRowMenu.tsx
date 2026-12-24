import { createElement as h, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import type { Translate, WorkspaceView } from '@dsh-workbench/shared';
import type { MenuEntry } from '@deepseek-ai/dsh-client-ui-primitives';
import {
  IconArchiveOutlineRegular,
  IconEditOutlineRegular,
  IconTrashOutlineRegular,
  Menu,
} from '@deepseek-ai/dsh-client-ui-primitives';
import { shouldToggleWorkspaceMenu } from '../workspace-state/workspace-menu-toggle';
import styles from './WorkspaceRowMenu.module.css';

export const WORKSPACE_MENU_TRIGGER = 'data-workspace-menu-trigger';

export type WorkspaceMenuAccessAction = 'workspace/rename' | 'workspace/archiveAllSessions' | 'workspace/delete';

export type WorkspaceMenuAccess = (workspaceId: string, action: WorkspaceMenuAccessAction) => boolean;

export interface WorkspaceMenuAnchor {
  readonly point: { readonly x: number; readonly y: number };
  readonly align: 'start' | 'end';
}

export interface WorkspaceMenuOpen extends WorkspaceMenuAnchor {
  readonly mode: 'toggle' | 'open';
}

export interface WorkspaceMenuTarget extends WorkspaceMenuAnchor {
  readonly workspace: WorkspaceView;
}

export function nextWorkspaceMenu(
  current: WorkspaceMenuTarget | null,
  workspace: WorkspaceView,
  open: WorkspaceMenuOpen,
): WorkspaceMenuTarget | null {
  const openFor = current?.workspace.workspaceId ?? null;
  if (shouldToggleWorkspaceMenu(open.mode, openFor, workspace.workspaceId)) return null;
  return { workspace, point: open.point, align: open.align };
}

export interface WorkspaceRowMenuProps {
  readonly target: WorkspaceMenuTarget | null;
  readonly t: Translate;
  readonly onClose: () => void;
  readonly onEdit: (workspace: WorkspaceView) => void;
  readonly onArchiveAll: (workspace: WorkspaceView) => void;
  readonly onDelete: (workspace: WorkspaceView) => void;
  readonly workspaceAccess: WorkspaceMenuAccess;
  readonly archivedIds: ReadonlySet<string>;
}

export function WorkspaceRowMenu({
  target,
  t,
  onClose,
  onEdit,
  onArchiveAll,
  onDelete,
  workspaceAccess,
  archivedIds,
}: WorkspaceRowMenuProps) {
  const items = useMemo((): readonly MenuEntry[] => {
    if (target === null) return [];
    const workspace = target.workspace;
    const entries: MenuEntry[] = [];
    if (workspaceAccess(workspace.workspaceId, 'workspace/rename')) {
      entries.push({
        id: 'edit',
        label: t('project.menu.edit'),
        icon: <IconEditOutlineRegular size={14} />,
      });
    }
    if (workspaceAccess(workspace.workspaceId, 'workspace/archiveAllSessions')) {
      entries.push({
        id: 'archiveAllSessions',
        label: t('project.menu.archiveAllSessions'),
        icon: <IconArchiveOutlineRegular size={14} />,
        disabled: workspace.sessionIds.every((id) => archivedIds.has(id)),
      });
    }
    if (workspaceAccess(workspace.workspaceId, 'workspace/delete')) {
      if (entries.length > 0) entries.push({ type: 'separator', id: 'workspace-menu-separator' });
      entries.push({
        id: 'delete',
        label: t('project.menu.delete'),
        danger: true,
        icon: <IconTrashOutlineRegular size={14} />,
      });
    }
    return entries;
  }, [target, t, workspaceAccess, archivedIds]);
  const open = target !== null;
  const point = target?.point;

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: Event): void => {
      const node = event.target;
      if (!(node instanceof Element)) return;
      if (node.closest(`.${styles.list}`) !== null) return;
      if (node.closest(`[${WORKSPACE_MENU_TRIGGER}]`) !== null) {
        event.stopPropagation();
        return;
      }
      onClose();
    };
    const escape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener('pointerdown', dismiss, true);
    window.addEventListener('keydown', escape, true);
    return () => {
      window.removeEventListener('pointerdown', dismiss, true);
      window.removeEventListener('keydown', escape, true);
    };
  }, [open, onClose]);

  const menu = (
    <Menu
      open={open}
      onClose={onClose}
      onSelect={(id) => {
        const workspace = target?.workspace;
        onClose();
        if (workspace === undefined) return;
        if (id === 'edit') {
          onEdit(workspace);
          return;
        }
        if (id === 'archiveAllSessions') {
          onArchiveAll(workspace);
          return;
        }
        if (id === 'delete') onDelete(workspace);
      }}
      items={items}
      anchor={null}
      portal
      className={point === undefined ? styles.portalRoot : undefined}
      autoFocus
      align={target?.align ?? 'end'}
      {...(point === undefined ? {} : { contextual: true, anchorPoint: point })}
      listClassName={styles.list}
    />
  );
  return createPortal(menu, document.body);
}
