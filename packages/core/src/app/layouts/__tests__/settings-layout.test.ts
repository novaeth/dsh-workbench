import { describe, expect, it } from 'vitest';
import { newWorkbenchVisibleOf } from '../workbench-settings/options/new-workbench-visibility';

describe('设置页', () => {
  it('★ 新建工作台只在网页版出现', () => {
    expect(newWorkbenchVisibleOf('web')).toBe(true);
    expect(newWorkbenchVisibleOf('desktop')).toBe(false);
  });

});
