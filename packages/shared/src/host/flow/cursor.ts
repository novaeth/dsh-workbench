import { evalPredicate, resolveValue } from './flow-expr.js';
import type {
  FlowDefinition,
  FlowNodeStep,
  FlowScope,
  FlowStep,
} from './types.js';

type BodyStepKind = 'action' | 'agent' | 'ai' | 'data' | 'flow';

export type FlowStepShape =
  | {
      [K in BodyStepKind]: {
        readonly kind: K;
        readonly step: Extract<FlowStep, Record<K, unknown>>;
      };
    }[BodyStepKind]
  | { readonly kind: 'none'; readonly step: FlowNodeStep };

export type FlowStepDecision = 'run' | 'skip' | 'stop';

export type FlowShapeKind = FlowStepShape['kind'];

export type FlowShapeField = 'when' | 'with' | 'retry' | 'poll' | 'forEach' | 'schema' | 'tools';

export const FLOW_SHAPE_FIELDS: Readonly<Record<FlowShapeKind, readonly FlowShapeField[]>> = {
  none: ['when', 'retry', 'poll', 'forEach', 'schema', 'tools'],
  flow: ['when', 'with'],
  data: ['when', 'retry'],
  agent: ['when', 'retry', 'forEach'],
  ai: ['when', 'retry', 'forEach'],
  action: ['when', 'with', 'retry', 'poll', 'forEach'],
};

export function flowShapeSupports(kind: FlowShapeKind, field: FlowShapeField): boolean {
  return FLOW_SHAPE_FIELDS[kind].includes(field);
}

export function flowShapeOf(step: FlowStep): FlowStepShape {
  if ('flow' in step) return { kind: 'flow', step };
  if ('agent' in step) return { kind: 'agent', step };
  if ('ai' in step) return { kind: 'ai', step };
  if ('data' in step) return { kind: 'data', step };
  if ('action' in step) return { kind: 'action', step };
  return { kind: 'none', step };
}

export function flowTargetOf(flow: FlowDefinition, scope: FlowScope): string {
  if (flow.target === undefined) return flow.id;
  const value = resolveValue(flow.target, scope);
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : flow.id;
}

export function flowStepDecisionOf(
  flow: FlowDefinition,
  step: FlowStep | undefined,
  scope: FlowScope,
): FlowStepDecision {
  if (flow.stopWhen !== undefined && evalPredicate(flow.stopWhen, scope)) return 'stop';
  if (step === undefined) return 'run';
  if (step.when !== undefined && !evalPredicate(step.when, scope)) return 'skip';
  return 'run';
}
