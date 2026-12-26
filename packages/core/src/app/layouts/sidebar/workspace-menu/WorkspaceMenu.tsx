import { createElement as h, useMemo } from 'react';
import type {
  DshMenuActionView,
  ReactNode,
  SnapshotSelectorHook,
} from '@dsh-workbench/shared';
import {
  IconArchiveOutlineRegular,
  IconBranchOutlineRegular,
  IconCopyOutlineRegular,
  IconEditOutlineRegular,
  IconMailReadOutlineRegular,
  IconMailUnreadOutlineRegular,
  IconPinFillRegular,
  IconPinOutlineRegular,
  IconTrashOutlineRegular,
  IconUnarchiveOutlineRegular,
  Menu,
  type MenuEntry,
  type MenuItem,
} from '@deepseek-ai/dsh-client-ui-primitives';
import type {
  WorkspaceMenuSelection,
  WorkspaceMenuState,
} from './workspace-menu';

export interface WorkspaceMenuProps {
  readonly useWorkspaceMenu: SnapshotSelectorHook<WorkspaceMenuState>;
  readonly select: (id: string) => WorkspaceMenuSelection;
  readonly onClose: () => void;
  readonly onDelete: (workspaceId: string) => void;
}

const WORKSPACE_ICONS: Readonly<Record<string, typeof IconEditOutlineRegular>> = {
  'workspace.rename': IconEditOutlineRegular,
  'workspace.delete': IconTrashOutlineRegular,
  'workspace.pin': IconPinOutlineRegular,
  'workspace.unpin': IconPinFillRegular,
  'workspace.archive': IconArchiveOutlineRegular,
  'workspace.unarchive': IconUnarchiveOutlineRegular,
  'workspace.fork': IconBranchOutlineRegular,
  'workspace.copy': IconCopyOutlineRegular,
  'workspace.markRead': IconMailReadOutlineRegular,
  'workspace.markUnread': IconMailUnreadOutlineRegular,
};

function iconOf(icon: DshMenuActionView['icon']): ReactNode {
  if (icon === undefined) return undefined;
  if (icon.src !== undefined) return h('img', { src: icon.src, alt: '', width: 16, height: 16 });
  const Icon = WORKSPACE_ICONS[icon.key];
  return Icon === undefined ? undefined : h(Icon, { size: 16 });
}

function menuEntriesOf(actions: readonly DshMenuActionView[]): MenuEntry[] {
  return actions.flatMap((action): MenuEntry[] => {
    const icon = iconOf(action.icon);
    const item: MenuItem = {
      id: action.id,
      label: action.label,
      ...(action.disabled === undefined ? {} : { disabled: action.disabled }),
      ...(action.danger === undefined ? {} : { danger: action.danger }),
      ...(icon === undefined ? {} : { icon }),
      ...(action.children === undefined ? {} : { submenu: menuEntriesOf(action.children) }),
    };
    return action.separatorBefore === true
      ? [{ type: 'separator', id: `${action.id}:separator` }, item]
      : [item];
  });
}

function isMenuTrigger(node: Node): boolean {
  return node instanceof Element && node.closest('[data-workspace-menu-trigger]') !== null;
}

export function WorkspaceMenu({
  useWorkspaceMenu,
  select,
  onClose,
  onDelete,
}: WorkspaceMenuProps) {
  const state = useWorkspaceMenu((value) => value);
  const actions = state.actions;
  const items = useMemo(
    () => menuEntriesOf(actions.filter((action) => action.afterContent !== true)),
    [actions],
  );
  const footer = useMemo(
    () => menuEntriesOf(actions.filter((action) => action.afterContent === true)),
    [actions],
  );
  if (state.target === null) return null;
  return (
    <Menu
      open
      anchor={null}
      portal
      autoFocus
      contextual
      align={state.align}
      anchorPoint={state.point ?? undefined}
      items={items}
      footer={footer.length === 0 ? undefined : footer}
      isExternalTrigger={isMenuTrigger}
      onSelect={(id) => {
        const result = select(id);
        if (result.kind === 'delete' && result.workspaceId !== null) onDelete(result.workspaceId);
      }}
      onClose={onClose}
    />
  );
}
