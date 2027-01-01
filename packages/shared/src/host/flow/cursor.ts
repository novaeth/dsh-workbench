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

export const FLOW_SHAPE_FIELD_NAMES = ['when', 'with', 'retry', 'poll', 'forEach', 'schema', 'tools'] as const;

export type FlowShapeField = (typeof FLOW_SHAPE_FIELD_NAMES)[number];

export const FLOW_SHAPE_FIELDS: Readonly<
  Record<FlowShapeKind, Readonly<Record<FlowShapeField, boolean>>>
> = {
  none: { when: true, with: false, retry: true, poll: true, forEach: true, schema: true, tools: true },
  flow: { when: true, with: true, retry: false, poll: false, forEach: false, schema: false, tools: false },
  data: { when: true, with: false, retry: true, poll: false, forEach: false, schema: false, tools: false },
  agent: { when: true, with: false, retry: true, poll: false, forEach: true, schema: false, tools: false },
  ai: { when: true, with: false, retry: true, poll: false, forEach: true, schema: false, tools: false },
  action: { when: true, with: true, retry: true, poll: true, forEach: true, schema: false, tools: false },
};

export function flowShapeSupports(kind: FlowShapeKind, field: FlowShapeField): boolean {
  return FLOW_SHAPE_FIELDS[kind][field];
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
