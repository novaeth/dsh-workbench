import { describe, expect, it } from 'vitest';
import { NEED_STATUS_RANK, worstNeedStatusOf, type NeedStatus } from '../needs.js';
import { sharedNeedBucketsOf } from '../need-rollup.js';
import { capabilityOf, libNeedOf, manifestOf, needStateOf } from '../../testing.js';

describe('NeedStatus 排名与共享桶聚合', () => {
  it('★ 排名固定：ok < unchecked < outdated < unsatisfied < missing', () => {
    const order: readonly NeedStatus[] = ['ok', 'unchecked', 'outdated', 'unsatisfied', 'missing'];
    expect(order.map((status) => NEED_STATUS_RANK[status])).toEqual([0, 1, 2, 3, 4]);
    expect(worstNeedStatusOf(['ok', 'unchecked'])).toBe('unchecked');
    expect(worstNeedStatusOf(['missing', 'outdated', 'unsatisfied'])).toBe('missing');
    expect(worstNeedStatusOf([])).toBe('ok');
  });

  it('★★ 共享桶取最差状态；放手的模块不算使用者也不贡献状态', () => {
    const lib = libNeedOf('shared-pkg', { version: '1.0.0', purpose: '共用' });
    const manifests = [manifestOf({ id: 'a', needs: [lib] }), manifestOf({ id: 'b', needs: [lib] })];
    const caps = new Map([
      ['a', capabilityOf('a', [needStateOf(lib, 'ok')])],
      ['b', capabilityOf('b', [needStateOf(lib, 'unchecked')])],
    ]);
    const buckets = sharedNeedBucketsOf({ manifests, capabilityOf: (id) => caps.get(id) });
    expect(buckets).toHaveLength(1);
    expect(buckets[0]?.status).toBe('unchecked');
    expect(buckets[0]?.users).toEqual(['a', 'b']);
    expect(buckets[0]?.purpose).toBe('共用');

    const released = sharedNeedBucketsOf({
      manifests,
      capabilityOf: (id) => caps.get(id),
      isReleased: (id) => id === 'b',
    });
    expect(released[0]?.users).toEqual(['a']);
    expect(released[0]?.status).toBe('ok');
  });
});
