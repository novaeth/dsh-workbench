import { describe, expect, it } from 'vitest';
import { checkProgressOf, checkTrackSpecOf } from '@/shared/api/host/market/market-check-progress';

describe('检查进度的读规格', () => {
  it('checkProgressOf 报 targets 阶段的检查进度', () => {
    expect(checkProgressOf('modules', 2, 5)).toMatchObject({
      kind: 'targets',
      done: 2,
      total: 5,
      stage: 'check',
      part: 'modules',
    });
    expect(checkProgressOf('plugins', 1, 3)).toMatchObject({ part: 'plugins', done: 1, total: 3 });
  });

  it('checkTrackSpecOf 从 0/N 开一条 check 读，失败码记 probe-error', () => {
    const spec = checkTrackSpecOf('plugins', 4);
    expect(spec).toMatchObject({
      purpose: 'check',
      scope: { mode: 'all' },
      progress: { kind: 'targets', done: 0, total: 4, stage: 'check', part: 'plugins' },
      failure: 'probe-error',
    });
  });
});