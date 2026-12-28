import { createElement as h } from 'react';
import type { SelectFieldOption, Translate, WorkspaceView } from '@dsh-workbench/shared';

import { IconFolderOpenRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import type { WorkspacePickerRow } from './workspace-picker';
import { WorkspaceRowAction } from '../workspace/WorkspaceRowAction';
import { WorkspaceRowLabel } from '../workspace/WorkspaceRowLabel';
import type { WorkspaceMenuOpen } from '../workspace/WorkspaceRowAction';
import { WorkspaceAttentionDot } from '../workspace/WorkspaceAttentionDot';

export interface WorkspaceItemsOptions {
  readonly rows: readonly WorkspacePickerRow[];
  readonly byId: ReadonlyMap<string, WorkspaceView>;
  readonly t: Translate;
  readonly onHover: (workspaceId: string | null) => void;
  readonly onMenu: (workspace: WorkspaceView, open: WorkspaceMenuOpen) => void;
}

export function workspaceOptions(options: WorkspaceItemsOptions): SelectFieldOption[] {
  const { rows, byId, t, onHover, onMenu } = options;
  const out: SelectFieldOption[] = [];
  for (const row of rows) {
    if (row.kind === 'ungrouped') {
      out.push({
        value: row.value,
        group: row.group,
        label: row.label.dir,
        icon: <IconFolderOpenRegular size={16} />,
      });
      continue;
    }
    const workspace = byId.get(row.workspaceId);
    if (workspace === undefined) continue;
    const openMenu = (open: WorkspaceMenuOpen): void => onMenu(workspace, open);
    out.push({
      value: row.value,
      group: row.group,
      icon:
        row.attention === null ? (
          <IconFolderOpenRegular size={16} />
        ) : (
          <WorkspaceAttentionDot attention={row.attention} t={t} />
        ),
      label: (
        <WorkspaceRowLabel
          workspace={workspace}
          defaultName={t('project.group.defaultWorkspace')}
          tooltip={row.tooltip}
          current={row.current}
          reveal={row.reveal}
          onHover={(hovering) => onHover(hovering ? row.workspaceId : null)}
          onMenu={openMenu}
          action={
            row.actionVisible ? (
              <WorkspaceRowAction
                workspace={workspace}
                t={t}
                menuOpen={row.menuOpen}
                onMenu={openMenu}
              />
            ) : undefined
          }
        />
      ),
    });
  }
  return out;
}
