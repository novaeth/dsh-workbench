import type { FlowDefinition } from '@dsh-workbench/core/contract';


export const FLOW_TARGET = 'sample';
export const RUN_TASK = 'project-overview-sample';
export const RUN_RESOURCE = 'project-overview-run';

export function sampleFlow(): FlowDefinition {
  return {
    id: 'sample',
    title: '读取目录 → 汇总',
    target: { $ref: 'in.path' },
    steps: [
      { id: 'read', title: '读取目录', action: 'read' },
      {
        id: 'summarize',
        title: '汇总',
        action: 'summarize',
        with: {
          files: { $ref: 'steps.read.files' },
          dirs: { $ref: 'steps.read.dirs' },
          bytes: { $ref: 'steps.read.bytes' },
        },
      },
    ],
  };
}
