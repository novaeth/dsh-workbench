import { describe, expect, it } from 'vitest';
import type { PublishPreview } from '@dsh-workbench/shared/contract/protocol/market-index';
import { publishVerdict, type PublishPreviewAsk, type PublishPreviewLookup } from '../publish-approval';

const PREVIEW: PublishPreview = {
  name: '@t/demo',
  version: '0.1.2',
  category: 'tools',
  market: {
    url: 'https://market.example.test/index.git',
    indexPath: 'plugins',
    artifactPath: 'artifacts',
    files: ['dist'],
    nextVersion: '0.1.3',
  },
};

function previewOf(value: PublishPreview | null): (ask: PublishPreviewAsk) => PublishPreviewLookup {
  return () => (value === null ? { ok: false, reason: '没有预览' } : { ok: true, preview: value });
}

describe('发布审批：坐标先判后问', () => {
  it('没有绝对版本：拒绝并给出版本，不弹卡', () => {
    const verdict = publishVerdict(
      { name: 'workbench_diy_publish', arguments: { unit: 'demo', target: 'market', source: 'team' } },
      previewOf(PREVIEW),
    );
    expect(verdict.kind).toBe('deny');
    const reason = verdict.kind === 'deny' ? verdict.reason : '';
    expect(reason).toContain('没有发起审批');
    expect(reason).toContain('version=0.1.3');
    expect(reason).toContain('target=market');
  });

  it('带绝对版本：卡片直接显示这个版本', () => {
    const verdict = publishVerdict(
      { name: 'workbench_diy_publish', arguments: { unit: 'demo', target: 'market', source: 'team', version: '0.2.0' } },
      previewOf(PREVIEW),
    );
    expect(verdict.kind).toBe('ask');
    expect(verdict.kind === 'ask' ? verdict.reason : '').toContain('@0.2.0');
  });

  it('refresh 不要求版本，也不弹版本卡', () => {
    const verdict = publishVerdict(
      { name: 'workbench_diy_publish', arguments: { unit: 'demo', target: 'market', refresh: true } },
      previewOf(PREVIEW),
    );
    expect(verdict.kind).toBe('ask');
  });

  it('版本不是 x.y.z：拒绝，不弹卡', () => {
    const verdict = publishVerdict(
      { name: 'workbench_diy_publish', arguments: { unit: 'demo', target: 'market', source: 'team', version: 'abc' } },
      previewOf(PREVIEW),
    );
    expect(verdict.kind).toBe('deny');
    expect(verdict.kind === 'deny' ? verdict.reason : '').toContain('x.y.z');
  });

  it('解析不到下一版就不拦（没有可照做的版本）', () => {
    const noNext: PublishPreview = { ...PREVIEW, market: { ...PREVIEW.market!, nextVersion: undefined } };
    const verdict = publishVerdict(
      { name: 'workbench_diy_publish', arguments: { unit: 'demo', target: 'market' } },
      previewOf(noNext),
    );
    expect(verdict.kind).toBe('ask');
  });

  it('组合表：refresh 带 version / 非市场 refresh / local 带 verify / 非市场带 source 都拒绝', () => {
    const denyOf = (argumentsOf: Record<string, unknown>): string => {
      const verdict = publishVerdict({ name: 'workbench_diy_publish', arguments: argumentsOf }, previewOf(PREVIEW));
      return verdict.kind === 'deny' ? verdict.reason : '';
    };
    expect(denyOf({ unit: 'demo', target: 'market', refresh: true, version: '0.2.0' })).toContain('不接受 version');
    expect(denyOf({ unit: 'demo', target: 'team', refresh: true })).toContain('刷新只对模块市场');
    expect(denyOf({ unit: 'demo', target: 'local', verify: true })).toContain('不能和 refresh / verify');
    expect(denyOf({ unit: 'demo', target: 'team', source: 'team' })).toContain('source 只用于模块市场');
  });
});
describe('门禁凭据开关关着：发布卡照问，并说明为什么这次不凭通行证', () => {
  const ask = { name: 'workbench_diy_publish', arguments: { unit: 'demo', target: 'team', version: '0.2.0' } };

  it('关着时 reason 里写清开关与「发布时会再运行自动检查」', () => {
    const verdict = publishVerdict(ask, previewOf(PREVIEW), undefined, () => ({ enabled: false, source: 'env' }));
    expect(verdict.kind).toBe('ask');
    const reason = verdict.kind === 'ask' ? verdict.reason : '';
    expect(reason).toContain('门禁凭据开关关着');
    expect(reason).toContain('发布时会再运行自动检查');
  });

  it('开着时不加这句：卡片只说这次发什么', () => {
    const verdict = publishVerdict(ask, previewOf(PREVIEW), undefined, () => ({ enabled: true, source: 'default' }));
    const reason = verdict.kind === 'ask' ? verdict.reason : '';
    expect(reason).not.toContain('门禁凭据开关关着');
  });
});
