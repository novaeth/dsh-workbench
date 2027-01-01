import { describe, expect, it } from 'vitest';
import {
  STEP_ROW_INITIAL,
  followedStepRow,
  stepRowStepOf,
  toggledStepRow,
} from '../step-row-state';

describe('启动体检步骤行的状态迁移', () => {
  it('状态变化才换标记；失败且可展开时自动展开并滚到顶部', () => {
    const first = stepRowStepOf(STEP_ROW_INITIAL, { status: 'running', expandable: false });
    expect(first.statusChanged).toBe(true);
    expect(first.scrollTo).toBeNull();
    const failed = stepRowStepOf(first.state, { status: 'failed', expandable: true });
    expect(failed.state).toEqual({ status: 'failed', expandable: true, expanded: true, follow: false });
    expect(failed.scrollTo).toBe('top');
  });

  it('展开可折叠；展开时跟到底部；滑出底部后停止跟随', () => {
    const row = { status: 'ok', expandable: true, expanded: false, follow: false };
    const opened = toggledStepRow(row);
    expect(opened).toEqual({ ...row, expanded: true, follow: true });
    expect(toggledStepRow(opened).expanded).toBe(false);
    expect(followedStepRow(opened, false).follow).toBe(false);
    expect(followedStepRow(opened, true)).toBe(opened);
    expect(toggledStepRow({ ...row, expandable: false })).toEqual({ ...row, expandable: false });
  });
});
