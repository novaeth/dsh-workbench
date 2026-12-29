import { describe, expect, it } from 'vitest';
import { SIDEBAR_CHILD_SLOTS } from '@dsh-workbench/shared';

describe('dsh 0.4 的 workspace 标题动作槽', () => {
  it('契约形状与上游的 list/root 一致', () => {
    expect(SIDEBAR_CHILD_SLOTS['sidebar.workspaces.header.action']).toEqual({ kind: 'list', scope: 'root' });
  });
});
