import { useMemo } from 'react';
import type { EnvironmentView, SessionStatusSnapshot, SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';

import { attentionOf, longTaskPresenceOf, type Attention, type LongTaskPresence } from '@/modules/sessions';
import { useShellLongTasks } from '@/shared/hooks/data/use-shell-long-tasks';
import { currentContextOf } from '@/app/layouts/current-context';

export interface SidebarAttentionInput {
  readonly items: readonly WorkspaceView[];
  readonly sessions: SessionsSnapshot;
  readonly environments: readonly EnvironmentView[];
  readonly statusById: SessionStatusSnapshot;
  readonly archived: readonly string[];
  readonly storedId: string | null;
  readonly panelActive: boolean;
}

export interface SidebarAttentionState {
  readonly current: WorkspaceView | null;
  readonly archivedIds: ReadonlySet<string>;
  readonly attention: Attention;
}

export function useSidebarAttention(input: SidebarAttentionInput): SidebarAttentionState {
  const { items, sessions, environments, statusById, archived, storedId, panelActive } = input;
  const archivedIds = useMemo(() => new Set(archived), [archived]);
  const current = currentContextOf({
    workspaces: items,
    sessions,
    environments,
    selectedWorkspaceId: storedId,
    panelActive,
  }).workspace;
  const attention = useMemo(
    () =>
      attentionOf({
        workspaces: items,
        sessions,
        statusById,
        archivedIds,
        currentWorkspaceId: current?.workspaceId ?? null,
      }),
    [items, sessions, statusById, archivedIds, current],
  );

  return { current, archivedIds, attention };
}

export function useLongTaskPresence(): LongTaskPresence {
  const runs = useShellLongTasks();
  return useMemo(() => longTaskPresenceOf(runs), [runs]);
}
