import type { Translate } from '@dsh-workbench/shared';
import { useLongTaskPresence } from '../workspace-state/use-attention';

export interface LongTaskStateProps {
  readonly sessionId: string;
  readonly t: Translate;
}

export interface LongTaskState {
  readonly waiting: boolean;
  readonly live: boolean;
  readonly done: boolean;
}

export function useLongTaskStateOf(sessionId: string): LongTaskState {
  const presence = useLongTaskPresence();
  return {
    waiting: presence.waitingBySession.has(sessionId),
    live: presence.bySession.has(sessionId),
    done: presence.doneBySession.has(sessionId),
  };
}

export function longTaskStateDotOf(waiting: boolean, live: boolean): 'warning' | 'ongoing' | 'done' {
  return waiting ? 'warning' : live ? 'ongoing' : 'done';
}

export function longTaskStateLabelOf(t: Translate, waiting: boolean, live: boolean): string {
  return t(waiting ? 'status.longTaskWaiting' : live ? 'status.longTask' : 'status.longTaskDone');
}
