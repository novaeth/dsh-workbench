import { describe, expect, it } from 'vitest';
import { brokenWorkbench } from '../release/bundle-workbench-version';

describe('工作台版本兜底', () => {
  it('读不到 profile 包时给出可恢复的坏行', () => {
    const supply = { recoveryCommand: () => 'dsh plugin install' } as never;
    const row = brokenWorkbench(supply, '/tmp/profile', '1.0.0');

    expect(row).toMatchObject({ broken: true, installed: '', spec: '1.0.0', rescue: 'dsh plugin install' });
  });
});
