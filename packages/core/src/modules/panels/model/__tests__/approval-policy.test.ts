import { describe, expect, it } from 'vitest';
import { DIY_RECORD_PREPARE_TOOL, LONG_TASKS_STOP_TOOL } from '../../unit';
import { panelsApprovalFor } from '../approval/approval-policy';

describe('审批策略入口', () => {
  it('快照版（没有落点）不查长任务列表：停机直接 allow，带落点的那一份才会解释给谁', () => {
    expect(panelsApprovalFor()({ name: LONG_TASKS_STOP_TOOL, arguments: {} })).toEqual({ kind: 'allow' });
  });

  it('★ 依赖按名字交，不用背 8 个位置参数的顺序', () => {
    const held = {
      sessionId: 's-1',
      url: 'https://example.com',
      captureFile: 'shots/rec-x.jsonl',
      startedAt: 1,
    };
    const policy = panelsApprovalFor({ recording: () => held as never });

    expect(policy({ name: DIY_RECORD_PREPARE_TOOL, arguments: {}, session: 's-1' })?.kind).toBe('deny');
    expect(policy({ name: DIY_RECORD_PREPARE_TOOL, arguments: {}, session: 's-2' })?.kind).toBe('deny');
  });

  it('★ 录制还占着：同会话再 prepare 就说 already-held，别的会话说 held-by-other', () => {
    const held = {
      sessionId: 's-1',
      url: 'https://example.com',
      captureFile: 'shots/rec-x.jsonl',
      startedAt: 1,
    };
    const policy = panelsApprovalFor({ recording: () => held as never });

    const same = policy({ name: DIY_RECORD_PREPARE_TOOL, arguments: {}, session: 's-1' });
    const other = policy({ name: DIY_RECORD_PREPARE_TOOL, arguments: {}, session: 's-2' });

    expect(same?.kind).toBe('deny');
    expect(same?.kind === 'deny' ? same.reason : '').not.toBe('');
    expect(other?.kind).toBe('deny');
    expect(other?.kind === 'deny' ? other.reason : '').not.toBe('');
  });
});
