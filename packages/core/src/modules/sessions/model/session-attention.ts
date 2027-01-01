import type { StateDotState } from '@deepseek-ai/dsh-client-ui-primitives';

export type PendingInteractionKind = 'approval' | 'plan-review' | 'question';

export interface AttentionNode {
  readonly pendingInteraction: PendingInteractionKind | undefined;
  readonly longTaskWaiting: boolean;
  readonly running: boolean;
  readonly runningSubagentCount: number;
  readonly longTask: boolean;
  readonly completed: boolean;
}

export type AttentionSeverity = Extract<StateDotState, 'warning' | 'ongoing' | 'done'>;

export interface NodeAttention {
  readonly severity: AttentionSeverity;
  readonly pending?: PendingInteractionKind | undefined;
}

export function attentionOfNode(node: AttentionNode): NodeAttention | undefined {
  if (node.pendingInteraction !== undefined) {
    return { severity: 'warning', pending: node.pendingInteraction };
  }
  if (node.longTaskWaiting) return { severity: 'warning' };
  if (node.running || node.runningSubagentCount > 0 || node.longTask) return { severity: 'ongoing' };
  if (node.completed) return { severity: 'done' };
  return undefined;
}
