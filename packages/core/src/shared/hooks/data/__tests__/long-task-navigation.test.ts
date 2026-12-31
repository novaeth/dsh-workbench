import { afterEach, describe, expect, it } from 'vitest';
import {
  createLongTaskNavigationRuntime,
  installLongTaskNavigationRuntime,
  openLongTaskDetailOf,
  openLongTaskWorkspace,
  setLongTaskNavigation,
} from '../long-task-navigation';

afterEach(() => {
  installLongTaskNavigationRuntime(createLongTaskNavigationRuntime());
});

describe('long-task 导航 seam：一个句柄同时承接详情与工作区', () => {
  it('注册后两次打开都落到同一份 navigation 上', () => {
    const calls: string[] = [];
    setLongTaskNavigation({
      openDetail: (unit, id) => calls.push(`detail:${unit}:${id}`),
      openWorkspace: (path, session) => calls.push(`workspace:${path}:${session ?? ''}`),
    });
    openLongTaskDetailOf('issues', 'r1');
    openLongTaskWorkspace('/proj/a', 's1');
    openLongTaskWorkspace('/proj/b');
    expect(calls).toEqual(['detail:issues:r1', 'workspace:/proj/a:s1', 'workspace:/proj/b:']);
  });

  it('复位后两个打开都是 no-op', () => {
    const calls: string[] = [];
    setLongTaskNavigation({
      openDetail: () => calls.push('detail'),
      openWorkspace: () => calls.push('workspace'),
    });
    setLongTaskNavigation(null);
    openLongTaskDetailOf('issues', 'r1');
    openLongTaskWorkspace('/proj/a');
    expect(calls).toEqual([]);
  });
});
