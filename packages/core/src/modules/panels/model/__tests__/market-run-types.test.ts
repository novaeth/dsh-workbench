import { describe, expect, it } from 'vitest';
import type { ActionProgress, ActionProgressReport, InstallRunOptions, InstallRunner } from '../market-transaction/market-run-types';

describe('市场动作进度类型', () => {
  it('进度报告可组合', () => {
    const progress: ActionProgress = { done: 1, total: 3, stage: 'execute' };
    const report: ActionProgressReport = (one) => {
      expect(one).toEqual(progress);
    };
    const options: InstallRunOptions = { report };
    const runner: Partial<InstallRunner> = { outputOf: () => '' };

    options.report?.(progress);
    expect(runner.outputOf?.()).toBe('');
  });
});
