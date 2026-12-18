import { describe, expect, it } from 'vitest';

import { FLOW_TARGET, RUN_RESOURCE, RUN_TASK, sampleFlow } from '../flow';

describe('示例流程的模型', () => {
  it('两步：先读取目录、再汇总，步骤 id 就是动作名', () => {
    const flow = sampleFlow();
    expect(flow.steps.map((step) => ('action' in step ? step.action : 'sub'))).toEqual([
      'read',
      'summarize',
    ]);
    expect(flow.target).toEqual({ $ref: 'in.path' });
  });

  it('流程 / 任务 / 资源的名字都指向这个单元', () => {
    expect(FLOW_TARGET).toBe('sample');
    expect(RUN_TASK).toBe('project-overview-sample');
    expect(RUN_RESOURCE).toBe('project-overview-run');
  });
});
