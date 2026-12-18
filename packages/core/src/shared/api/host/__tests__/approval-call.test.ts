import { describe, expect, it } from 'vitest';
import { approvalCallOf } from '../tool/approval-call';

describe('审批调用形状', () => {
  it('没有执行上下文时只带工具名', () => {
    expect(approvalCallOf(undefined, 'demo_tool')).toEqual({ name: 'demo_tool', arguments: undefined });
  });

  it('从执行上下文取工作区、会话与参数', () => {
    const call = approvalCallOf(
      { arguments: { path: '/w/x' }, agent: { session: { id: 's1', header: { cwd: '/w/x' } } } },
      'demo_tool',
    );
    expect(call).toEqual({
      name: 'demo_tool',
      arguments: { path: '/w/x' },
      workspace: '/w/x',
      session: 's1',
    });
  });
});
