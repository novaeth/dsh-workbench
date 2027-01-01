import type { Translate } from '@dsh-workbench/shared';
import type { StateDotState } from '@deepseek-ai/dsh-client-ui-primitives';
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

export type LongTaskStateDot = Extract<StateDotState, 'warning' | 'ongoing' | 'done'>;

export function longTaskStateDotOf(waiting: boolean, live: boolean): LongTaskStateDot {
  return waiting ? 'warning' : live ? 'ongoing' : 'done';
}

export function longTaskStateLabelOf(t: Translate, waiting: boolean, live: boolean): string {
  return t(waiting ? 'status.longTaskWaiting' : live ? 'status.longTask' : 'status.longTaskDone');
}
