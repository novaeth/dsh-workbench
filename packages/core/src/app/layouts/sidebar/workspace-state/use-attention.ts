import { useMemo } from 'react';
import type { SessionStatusSnapshot, SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';

import { attentionOf, longTaskPresenceOf, type Attention, type LongTaskPresence } from '@/modules/sessions';
import { useShellLongTasks } from '@/shared/hooks/data/use-shell-long-tasks';

export interface SidebarAttentionInput {
  readonly items: readonly WorkspaceView[];
  readonly sessions: SessionsSnapshot;
  readonly current: WorkspaceView | null;
  readonly statusById: SessionStatusSnapshot;
  readonly archived: readonly string[];
}

export interface SidebarAttentionState {
  readonly archivedIds: ReadonlySet<string>;
  readonly attention: Attention;
}

export function useSidebarAttention(input: SidebarAttentionInput): SidebarAttentionState {
  const { items, sessions, current, statusById, archived } = input;
  const archivedIds = useMemo(() => new Set(archived), [archived]);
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

  return { archivedIds, attention };
}

export function useLongTaskPresence(): LongTaskPresence {
  const runs = useShellLongTasks();
  return useMemo(() => longTaskPresenceOf(runs), [runs]);
}
