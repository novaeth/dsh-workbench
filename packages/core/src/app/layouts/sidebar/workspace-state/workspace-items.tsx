import { createElement as h } from 'react';
import type { SelectFieldOption, Translate, WorkspaceView } from '@dsh-workbench/shared';
import type { WorkspaceAttention } from '@/modules/sessions';

import { IconFolderOpenRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import type { WorkspaceSectionPlan } from './workspace-groups';
import { WorkspaceRowAction } from '../workspace/WorkspaceRowAction';
import { WorkspaceRowLabel } from '../workspace/WorkspaceRowLabel';
import type { WorkspaceMenuOpen } from '../workspace/WorkspaceRowAction';
import { WorkspaceAttentionDot } from '../workspace/WorkspaceAttentionDot';

export interface WorkspaceItemsOptions {
  readonly sections: readonly WorkspaceSectionPlan<WorkspaceView>[];
  readonly currentId: string | null;
  readonly revealId: string | null;
  readonly hoverId: string | null;
  readonly openMenuId: string | null;
  readonly t: Translate;
  readonly attention: ReadonlyMap<string, WorkspaceAttention>;
  readonly tooltips: ReadonlyMap<string, string>;
  readonly onHover: (workspaceId: string | null) => void;
  readonly onMenu: (workspace: WorkspaceView, open: WorkspaceMenuOpen) => void;
  readonly ungrouped?: UngroupedItem | undefined;
}

export interface UngroupedItem {
  readonly id: string;
  readonly label: string;
}

export function workspaceOptions(options: WorkspaceItemsOptions): SelectFieldOption[] {
  const { sections, currentId, revealId, hoverId, openMenuId, t, attention, tooltips, onHover, onMenu, ungrouped } = options;
  const rowOf = (workspace: WorkspaceView, group: string | undefined): SelectFieldOption => {
    const own = attention.get(workspace.workspaceId) ?? null;
    const openMenu = (open: WorkspaceMenuOpen): void => onMenu(workspace, open);
    return {
      value: workspace.workspaceId,
      group,
      icon: own === null ? <IconFolderOpenRegular size={16} /> : <WorkspaceAttentionDot attention={own} t={t} />,
      label: (
        <WorkspaceRowLabel
          workspace={workspace}
          defaultName={t('project.group.defaultWorkspace')}
          tooltip={tooltips.get(workspace.workspaceId) ?? ''}
          current={workspace.workspaceId === currentId}
          reveal={workspace.workspaceId === revealId}
          onHover={(hovering) => onHover(hovering ? workspace.workspaceId : null)}
          onMenu={openMenu}
          action={
            hoverId === workspace.workspaceId || openMenuId === workspace.workspaceId ? (
              <WorkspaceRowAction
                workspace={workspace}
                t={t}
                menuOpen={openMenuId === workspace.workspaceId}
                onMenu={openMenu}
              />
            ) : undefined
          }
        />
      ),
    };
  };
  const ungroupedRow = (item: UngroupedItem, group: string | undefined): SelectFieldOption => ({
    value: item.id,
    group,
    label: item.label,
    icon: <IconFolderOpenRegular size={16} />,
  });
  const rows = sections.flatMap((section) => {
    const own = section.items.map((workspace) => rowOf(workspace, section.heading ?? undefined));
    if (section.id !== 'defaultWorkspace' || ungrouped === undefined) return own;
    return [...own, ungroupedRow(ungrouped, section.heading ?? undefined)];
  });
  if (ungrouped === undefined) return rows;
  if (sections.some((section) => section.id === 'defaultWorkspace')) return rows;
  return [...rows, ungroupedRow(ungrouped, undefined)];
}
