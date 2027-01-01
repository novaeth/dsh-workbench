import { describe, expect, it } from 'vitest';
import type { PublishPreview } from '@dsh-workbench/shared/contract/protocol/market-index';
import { publishGapTextOf, publishGapsFor } from '../publish/publish-gaps';

const previewOf = (over: Partial<PublishPreview> = {}): PublishPreview => ({
  name: '@t/demo',
  version: '1.0.0',
  ...over,
});

describe('publishGapTextOf', () => {
  it('每类缺口都有自己的说法', () => {
    expect(publishGapTextOf({ kind: 'gate' })).toBe('自动检查（workbench_diy_gate）要跑过且未过期');
    expect(publishGapTextOf({ kind: 'category' })).toBe('分类未设置（category）');
    expect(publishGapTextOf({ kind: 'changelog', version: '1.2.3' })).toBe(
      '更新日志缺 1.2.3（changelogNote）',
    );
    expect(publishGapTextOf({ kind: 'acceptance', state: 'missing', checked: 0, total: 0 })).toBe(
      '还没有 design.json（先建卡验收）',
    );
    expect(publishGapTextOf({ kind: 'acceptance', state: 'empty', checked: 0, total: 0 })).toBe(
      '验收清单为空（design.json）',
    );
    expect(publishGapTextOf({ kind: 'acceptance', state: 'incomplete', checked: 2, total: 5 })).toBe(
      '验收还差 3 条（design accept）',
    );
  });
});

describe('publishGapsFor', () => {
  it('没有预览就不算缺口', () => {
    expect(publishGapsFor(null, { target: 'market', gatesOn: true })).toEqual([]);
  });

  it('按目标 / 门禁 / 验收与日志事实列出全部缺口', () => {
    const gaps = publishGapsFor(previewOf({ changelog: { version: '1.0.0', missing: true } }), {
      target: 'market',
      gatesOn: true,
    });
    expect(gaps).toEqual([
      '自动检查（workbench_diy_gate）要跑过且未过期',
      '分类未设置（category）',
      '更新日志缺 1.0.0（changelogNote）',
      '还没有 design.json（先建卡验收）',
    ]);
  });

  it('skip 只压掉对应那一类缺口', () => {
    const preview = previewOf({
      category: 'tools',
      changelog: { version: '1.0.0', missing: true },
      acceptance: { checked: 1, total: 3 },
    });
    expect(publishGapsFor(preview, { target: 'market', gatesOn: true, skip: 'changelog' })).toEqual([
      '自动检查（workbench_diy_gate）要跑过且未过期',
      '验收还差 2 条（design accept）',
    ]);
    expect(publishGapsFor(preview, { target: 'market', gatesOn: true, skip: 'gate' })).toEqual([
      '更新日志缺 1.0.0（changelogNote）',
      '验收还差 2 条（design accept）',
    ]);
    expect(publishGapsFor(preview, { target: 'market', gatesOn: false, skip: 'none' })).toEqual([
      '更新日志缺 1.0.0（changelogNote）',
      '验收还差 2 条（design accept）',
    ]);
  });
});
