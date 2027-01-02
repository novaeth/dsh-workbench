import { describe, expect, it } from 'vitest';
import { timeEntryHitOf, timeEntryHits } from '../selfcheck/checks/seam-intent.mjs';

describe('宿主时间判据（timeEntryHits）', () => {
  it('modules/*/model 里出现 Date.now 必须报红', () => {
    expect(timeEntryHitOf('packages/core/src/modules/panels/model/diy/diy-tools.ts', 'const at = Date.now();')).toBe(
      'packages/core/src/modules/panels/model/diy/diy-tools.ts:1',
    );
  });

  it('无参 new Date() 与 Date.now 同样命中，带参 new Date(x) 不算', () => {
    expect(timeEntryHitOf('packages/shared/src/host/runtime/lease.ts', 'const at = new Date().toISOString();')).toBe(
      'packages/shared/src/host/runtime/lease.ts:1',
    );
    expect(timeEntryHitOf('packages/shared/src/host/runtime/time.ts', 'return new Date(now()).toISOString();')).toBeUndefined();
  });

  it('kernel/host 与 app/host 同样算宿主侧', () => {
    expect(timeEntryHitOf('packages/core/src/kernel/host/unit-registry.ts', '\nconst at = Date.now();')).toBe(
      'packages/core/src/kernel/host/unit-registry.ts:2',
    );
    expect(timeEntryHitOf('packages/core/src/app/host/seat.ts', 'Date.now()')).toBe(
      'packages/core/src/app/host/seat.ts:1',
    );
  });

  it('浏览器侧 / 注入页面脚本 / time.ts 本体不算', () => {
    expect(timeEntryHitOf('packages/core/src/app/layouts/board.ts', 'Date.now()')).toBeUndefined();
    expect(
      timeEntryHitOf('packages/core/src/modules/panels/model/diy/diy-page-script-protocol.ts', 'Date.now()'),
    ).toBeUndefined();
    expect(timeEntryHitOf('packages/shared/src/host/runtime/time.ts', 'Date.now()')).toBeUndefined();
  });

  it('当前仓库宿主源码零命中', () => {
    expect(timeEntryHits()).toEqual([]);
  });
});
