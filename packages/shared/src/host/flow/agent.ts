import { flowUses } from './scan.js';
import type { FlowDefinition } from './types.js';

const MAX_SUMMARY = 40;


export function flowUsesAgents(flow: FlowDefinition): boolean {
  return flowUses(flow, 'agent');
}


export function agentStopReasonText(stopReason: string): string {
  if (stopReason === 'aborted') return 'agent 被停下了';
  if (stopReason === 'error') return 'agent 出错了';
  if (stopReason === 'max-tokens') return 'agent 到输出上限还没给结论';
  if (stopReason === 'refusal') return 'agent 拒绝了这个任务';
  return `agent 未完成（${stopReason}）`;
}


export function agentSummaryOf(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const line = value
    .split('\n')
    .map((part) => part.trim())
    .find((part) => part !== '');
  if (line === undefined) return undefined;
  return line.length <= MAX_SUMMARY ? line : `${line.slice(0, MAX_SUMMARY - 1)}…`;
}
