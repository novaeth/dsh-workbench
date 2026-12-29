import { describe, expect, it } from 'vitest';
import type { BundleApplication, BundleSupplyState } from '@dsh-workbench/shared';
import { marketWriteResultOf } from '../market-write-result';

const result = (application: BundleApplication, supplyState?: BundleSupplyState) =>
  marketWriteResultOf({ application, stage: 'install' }, supplyState);

describe('marketWriteResultOf：application × supply.state 矩阵', () => {
  it('applied → effective；restart-required → written；两者都算 effective', () => {
    expect(result('applied', 'installed')).toMatchObject({ kind: 'effective', effective: true, failed: false });
    expect(result('restart-required', 'pending-restart')).toMatchObject({
      kind: 'written',
      effective: true,
      failed: false,
    });
  });

  it('overridden 单独分类，不算失败也不算生效', () => {
    expect(result('overridden', 'installed')).toMatchObject({
      kind: 'overridden',
      effective: false,
      failed: false,
    });
  });

  it('failed / cancelled 分开；failed 仍是 shared 的 failed 派生', () => {
    expect(result('failed', 'failed')).toMatchObject({ kind: 'failed', effective: false, failed: true });
    expect(result('cancelled', 'installed')).toMatchObject({
      kind: 'cancelled',
      effective: false,
      failed: true,
    });
  });

  it('supply.state not-a-module 在 applied / overridden 上归 not-a-module，失败/取消/待重启优先', () => {
    expect(result('applied', 'not-a-module').kind).toBe('not-a-module');
    expect(result('overridden', 'not-a-module').kind).toBe('not-a-module');
    expect(result('failed', 'not-a-module').kind).toBe('failed');
    expect(result('cancelled', 'not-a-module').kind).toBe('cancelled');
    expect(result('restart-required', 'not-a-module').kind).toBe('written');
  });

  it('★ 模块装上了但必需依赖没装成 → partial：写入生效、不算失败', () => {
    expect(result('applied', 'failed')).toMatchObject({ kind: 'partial', effective: true, failed: false });
    expect(result('restart-required', 'failed')).toMatchObject({ kind: 'partial', effective: true, failed: false });
  });

  it('★ 失败 / 取消 / 被覆盖 / 非模块 / 待重启 与供给失败的优先级不乱', () => {
    expect(result('failed', 'failed')).toMatchObject({ kind: 'failed', failed: true });
    expect(result('cancelled', 'failed')).toMatchObject({ kind: 'cancelled', failed: true });
    expect(result('overridden', 'failed')).toMatchObject({ kind: 'overridden', effective: false, failed: false });
    expect(result('applied', 'not-a-module').kind).toBe('not-a-module');
    expect(result('applied', 'pending-restart').kind).toBe('effective');
    expect(result('restart-required', 'pending-restart').kind).toBe('written');
  });
});
