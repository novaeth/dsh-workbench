import { describe, expect, it } from 'vitest';
import type { PublishPreview } from '@dsh-workbench/shared/contract/protocol/market-index';
import { publishVerdict, type PublishPreviewAsk, type PublishPreviewLookup } from '../publish/publish-approval';

const PREVIEW: PublishPreview = {
  name: '@t/demo',
  version: '0.1.2',
  category: 'tools',
  market: {
    sourceId: 'team',
    url: 'https://market.example.test/index.git',
    indexPath: 'plugins',
    artifactPath: 'artifacts',
    files: ['dist'],
    nextVersion: '0.1.3',
    latestPublished: '0.1.2',
  },
};

function marketPreview(version: string, latestPublished: string, nextVersion?: string): PublishPreview {
  return {
    name: '@t/demo',
    version,
    category: 'tools',
    market: {
      sourceId: 'team',
      url: 'https://market.example.test/index.git',
      indexPath: 'plugins',
      artifactPath: 'artifacts',
      files: ['dist'],
      latestPublished,
      ...(nextVersion === undefined ? {} : { nextVersion }),
    },
  };
}

function previewOf(value: PublishPreview | null): (ask: PublishPreviewAsk) => PublishPreviewLookup {
  return () => (value === null ? { ok: false, reason: '没有预览' } : { ok: true, preview: value });
}

describe('发布审批：坐标先判后问', () => {
  it('没给 version：拒绝并给出坐标与已发布最高版本，不弹卡', () => {
    const verdict = publishVerdict(
      { name: 'workbench_diy_publish', arguments: { unit: 'demo', target: 'market', source: 'team' } },
      previewOf(PREVIEW),
    );
    expect(verdict.kind).toBe('deny');
    const reason = verdict.kind === 'deny' ? verdict.reason : '';
    expect(reason).toContain('发布坐标未定全');
    expect(reason).toContain('还没进审批');
    expect(reason).toContain('version 也没给');
    expect(reason).toContain('target=market');
    expect(reason).toContain('source=team');
    expect(reason).toContain('高于 0.1.2');
    expect(reason).toContain('例如 0.1.3');
    expect(reason).toContain('workbench_diy_gate');
  });

  it('自己给档位（minor）就放行：档位由 agent 定，工具只兜下限', () => {
    const verdict = publishVerdict(
      { name: 'workbench_diy_publish', arguments: { unit: 'demo', target: 'market', source: 'team', version: 'minor' } },
      previewOf(PREVIEW),
    );
    expect(verdict.kind).not.toBe('deny');
  });

  it('没这个来源：拒绝并列出可发布的 id，不弹卡', () => {
    const preview: PublishPreview = {
      ...PREVIEW,
      market: undefined,
      sources: [
        { id: 'team', label: '团队', url: 'git@example.test:team.git', policy: 'artifacts-in-repo', selected: true },
        { id: 'public', label: '公共', url: 'git@example.test:public.git', policy: 'artifacts-in-repo', selected: false },
      ],
      sourceProblem: { id: 'nope', reason: 'missing', known: ['team', 'public'] },
    };
    const verdict = publishVerdict(
      { name: 'workbench_diy_publish', arguments: { unit: 'demo', target: 'market', source: 'nope', version: '0.2.0' } },
      previewOf(preview),
    );
    expect(verdict.kind).toBe('deny');
    const reason = verdict.kind === 'deny' ? verdict.reason : '';
    expect(reason).toContain('没有这个模块来源：nope');
    expect(reason).toContain('team、public');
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

  it('绝对版本不高于已发布的最高版本：拒绝，并点出最高版本', () => {
    const verdict = publishVerdict(
      { name: 'workbench_diy_publish', arguments: { unit: 'demo', target: 'market', source: 'team', version: '0.1.2' } },
      previewOf(PREVIEW),
    );
    expect(verdict.kind).toBe('deny');
    const reason = verdict.kind === 'deny' ? verdict.reason : '';
    expect(reason).toContain('version=0.1.2 不可用');
    expect(reason).toContain('最高版本是 0.1.2');
    expect(reason).toContain('高于');
    expect(reason).toContain('patch / minor / major');
  });

  it('解析不到下一版也拒绝缺 version：版本必须自己定', () => {
    const noNext: PublishPreview = { ...PREVIEW, market: { ...PREVIEW.market!, nextVersion: undefined } };
    const verdict = publishVerdict(
      { name: 'workbench_diy_publish', arguments: { unit: 'demo', target: 'market' } },
      previewOf(noNext),
    );
    expect(verdict.kind).toBe('deny');
    const reason = verdict.kind === 'deny' ? verdict.reason : '';
    expect(reason).toContain('version 也没给');
    expect(reason).toContain('高于 0.1.2');
    expect(reason).toContain('不低于 0.1.2');
  });

  it('非市场出口缺 version 也拒绝：版本不能靠默认', () => {
    const preview: PublishPreview = { ...PREVIEW, market: undefined, registry: 'https://npm.example.test/' };
    const verdict = publishVerdict(
      { name: 'workbench_diy_publish', arguments: { unit: 'demo', target: 'team' } },
      previewOf(preview),
    );
    expect(verdict.kind).toBe('deny');
    const reason = verdict.kind === 'deny' ? verdict.reason : '';
    expect(reason).toContain('version 也没给');
    expect(reason).toContain('不低于 0.1.2');
  });

  it('非市场出口也读顶层版本事实：绝对版本不高于已发布最高仍拒绝', () => {
    const preview: PublishPreview = {
      ...PREVIEW,
      market: undefined,
      registry: 'https://npm.example.test/',
      latestPublished: '1.2.8',
      nextVersion: '1.2.9',
    };
    const verdict = publishVerdict(
      { name: 'workbench_diy_publish', arguments: { unit: 'demo', target: 'team', version: '1.2.8' } },
      previewOf(preview),
    );
    expect(verdict.kind).toBe('deny');
    expect(verdict.kind === 'deny' ? verdict.reason : '').toContain('最高版本是 1.2.8');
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

describe('预发布版本与转正式版：按 SemVer 比较', () => {
  it('1.8.0 → 1.8.1-alpha.0 → 1.8.1-alpha.1 → 1.8.1 都放行', () => {
    const cases: readonly (readonly [string, string, string])[] = [
      ['1.8.0', '1.8.0', '1.8.1-alpha.0'],
      ['1.8.1-alpha.0', '1.8.1-alpha.0', '1.8.1-alpha.1'],
      ['1.8.1-alpha.1', '1.8.1-alpha.1', '1.8.1'],
    ];
    for (const [local, published, asked] of cases) {
      const verdict = publishVerdict(
        { name: 'workbench_diy_publish', arguments: { unit: 'demo', target: 'market', version: asked } },
        previewOf(marketPreview(local, published)),
      );
      expect(verdict.kind).toBe('ask');
    }
  });

  it('等于已发布的预发布版本：拒绝，并点出已发布最高版本', () => {
    const verdict = publishVerdict(
      {
        name: 'workbench_diy_publish',
        arguments: { unit: 'demo', target: 'market', version: '1.8.1-alpha.1' },
      },
      previewOf(marketPreview('1.8.1-alpha.1', '1.8.1-alpha.1', '1.8.1')),
    );
    expect(verdict.kind).toBe('deny');
    const reason = verdict.kind === 'deny' ? verdict.reason : '';
    expect(reason).toContain('最高版本是 1.8.1-alpha.1');
  });

  it('预发布基线给 patch：审批屏显示 semver 算出的正式版，不显示当前预发布号', () => {
    const verdict = publishVerdict(
      { name: 'workbench_diy_publish', arguments: { unit: 'demo', target: 'market', version: 'patch' } },
      previewOf(marketPreview('1.8.1-alpha.1', '1.8.1-alpha.1', '1.8.1')),
    );
    expect(verdict.kind).toBe('ask');
    const reason = verdict.kind === 'ask' ? verdict.reason : '';
    expect(reason).toContain('@t/demo@1.8.1');
    expect(reason).not.toContain('@t/demo@1.8.1-alpha.1');
  });

  it('档位从已发布最高版本起算：本地 1.8.0、市场最高 1.9.0 时 minor 给出 1.10.0', () => {
    const verdict = publishVerdict(
      { name: 'workbench_diy_publish', arguments: { unit: 'demo', target: 'market', version: 'minor' } },
      previewOf(marketPreview('1.8.0', '1.9.0', '1.9.1')),
    );
    expect(verdict.kind).toBe('ask');
    const reason = verdict.kind === 'ask' ? verdict.reason : '';
    expect(reason).toContain('@t/demo@1.10.0');
  });

  it('绝对版本低于本地未发布版本：拒绝', () => {
    const verdict = publishVerdict(
      { name: 'workbench_diy_publish', arguments: { unit: 'demo', target: 'market', version: '1.9.0' } },
      previewOf(marketPreview('2.0.0', '1.8.0', '2.0.1')),
    );
    expect(verdict.kind).toBe('deny');
    const reason = verdict.kind === 'deny' ? verdict.reason : '';
    expect(reason).toContain('2.0.0');
    expect(reason).toContain('低于');
    expect(reason).toContain('最高版本是 1.8.0');
  });
});

describe('发布请求校验：标签与分类在审批前拒绝，合法输入照常放行', () => {
  const verdictOf = (argumentsOf: Record<string, unknown>) =>
    publishVerdict(
      {
        name: 'workbench_diy_publish',
        arguments: { unit: 'demo', target: 'market', source: 'team', version: '0.2.0', ...argumentsOf },
      },
      previewOf(PREVIEW),
    );
  const denyReasonOf = (argumentsOf: Record<string, unknown>): string => {
    const verdict = verdictOf(argumentsOf);
    return verdict.kind === 'deny' ? verdict.reason : '';
  };

  it('标签含换行 / 空串 / 非字符串：审批直接拒，文案与请求校验同一句', () => {
    for (const labels of [['一\n二'], [''], [1]]) {
      expect(denyReasonOf({ labels })).toBe('标签是 1–2 个短词：每项一行非空文字');
    }
  });

  it('标签超过两个：拒绝沿用审批既有句子', () => {
    expect(denyReasonOf({ labels: ['一', '二', '三'] })).toBe(
      '标签最多两个（收到 3 个）。挑选最能说明该模块用途的 1–2 个。',
    );
  });

  it('分类含换行：审批直接拒', () => {
    expect(denyReasonOf({ category: '任务\n协作' })).toBe('分类只接受一个短词，不能包含换行。');
  });

  it('合法标签与分类：照常 ask', () => {
    expect(verdictOf({ labels: ['发布', '构建'], category: '任务与协作' }).kind).toBe('ask');
  });

  it('target / refresh / version 组合问题仍先于标签 / 分类问题', () => {
    expect(denyReasonOf({ target: 'local', verify: true, labels: ['一\n二'] })).toContain('target=local');
    expect(denyReasonOf({ target: 'team', refresh: true, category: 'a\nb' })).toContain('刷新只对模块市场');
  });
});
describe('门禁凭据开关关着：发布卡照问，并说明为什么这次不凭通行证', () => {
  const ask = { name: 'workbench_diy_publish', arguments: { unit: 'demo', target: 'team', version: '0.2.0' } };

  it('关着时 reason 里写清开关与「发布时会再运行自动检查」', () => {
    const verdict = publishVerdict(ask, previewOf(PREVIEW), undefined, () => ({ enabled: false, source: 'env' }));
    expect(verdict.kind).toBe('ask');
    const reason = verdict.kind === 'ask' ? verdict.reason : '';
    expect(reason).toContain('自动检查凭据已关闭');
    expect(reason).toContain('发布时仍会运行自动检查');
  });

  it('开着时不加这句：卡片只说这次发什么', () => {
    const verdict = publishVerdict(ask, previewOf(PREVIEW), undefined, () => ({ enabled: true, source: 'default' }));
    const reason = verdict.kind === 'ask' ? verdict.reason : '';
    expect(reason).not.toContain('自动检查凭据已关闭');
  });
});
