import type {
  RecentSeatRow,
  SnapshotSelectorHook,
  SessionStatusSnapshot,
  SessionsSnapshot,
  WorkspaceView,
} from '@dsh-workbench/shared';
import type { LongTaskPresence } from '@/modules/sessions';
import type { SessionRowActionProps } from '../session/session-row-props';

export interface RecentGroupProps extends SessionRowActionProps {
  readonly workspaces: readonly WorkspaceView[];
  readonly sessions: SessionsSnapshot;
  readonly statusById: SessionStatusSnapshot;
  readonly archivedIds: ReadonlySet<string>;
  readonly orderIds: readonly string[];
  readonly orderRows: Readonly<Record<string, RecentSeatRow>>;
  readonly orderLoaded: boolean;
  readonly pinnedIds: readonly string[];
  readonly engaged: ReadonlySet<string>;
  readonly longTasks: LongTaskPresence;
  readonly panelActive: boolean;
  readonly useSessionMenuOpener: SnapshotSelectorHook<string | null>;
}
