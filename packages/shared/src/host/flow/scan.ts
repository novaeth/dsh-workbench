import type { FlowDefinition } from './types.js';


export function flowUses(flow: FlowDefinition, kind: 'agent' | 'ai' | 'data'): boolean {
  for (const step of flow.steps) {
    if (kind in step) return true;
    if ('flow' in step && flowUses(step.flow, kind)) return true;
  }
  return false;
}
