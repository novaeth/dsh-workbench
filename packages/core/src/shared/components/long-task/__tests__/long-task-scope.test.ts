import { describe, expect, it } from 'vitest';
import type { ShellLongTaskRow } from '@dsh-workbench/shared';
import { longTaskInWorkspace } from '../long-task-scope';

const row = (workspace: string): ShellLongTaskRow => ({ workspace }) as ShellLongTaskRow;

describe('长任务行归哪个看板根（包含关系，不是字符串精确相等）', () => {
  it('workspace 为 null 表示不限', () => {
    expect(longTaskInWorkspace(row('/w/main/sub'), null)).toBe(true);
  });

  it('★ 行记原始 cwd、板根是登记文件夹：子路径仍归这个根', () => {
    expect(longTaskInWorkspace(row('/w/main'), '/w/main')).toBe(true);
    expect(longTaskInWorkspace(row('/w/main/sub'), '/w/main')).toBe(true);
  });

  it('别的工作区、前缀像但不在里面、比板根更浅的路径都不归它', () => {
    expect(longTaskInWorkspace(row('/w/other'), '/w/main')).toBe(false);
    expect(longTaskInWorkspace(row('/w/main-other'), '/w/main')).toBe(false);
    expect(longTaskInWorkspace(row('/w'), '/w/main')).toBe(false);
  });
});
