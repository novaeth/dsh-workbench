import { describe, expect, it } from 'vitest';
import type { ApprovalCall } from '@dsh-workbench/shared/host-internal/unit';
import { argsOf } from '../approval/approval-args';

function callWith(args: unknown): ApprovalCall {
  return { tool: 'demo', arguments: args } as unknown as ApprovalCall;
}

describe('审批调用入参：argsOf', () => {
  it('★ 对象原样返回，null / 标量给空对象', () => {
    const raw = { a: 1 };
    expect(argsOf(callWith(raw))).toBe(raw);
    expect(argsOf(callWith(null))).toEqual({});
    expect(argsOf(callWith('x'))).toEqual({});
    expect(argsOf(callWith(undefined))).toEqual({});
  });
});
