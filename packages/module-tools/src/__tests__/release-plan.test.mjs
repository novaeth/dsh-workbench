import { describe, expect, it } from 'vitest';

import { releasePlanOf, releaseTargetOf } from '../release/release-plan.mjs';
import { NeedsUser, ReleaseError } from '../release/release-util.mjs';

const CHANGELOG = [
  '# 更新日志',
  '',
  '## v1.0.0',
  '',
  '`2026-10-26`',
  '',
  '### ✨ 新增',
  '',
  '- 初始版本',
  '',
  '## v1.1.0',
  '',
  '`2026-10-26`',
  '',
  '### ✨ 新增',
  '',
  '- 一点一版',
  '',
  '## v1.2.0',
  '',
  '`2026-10-26`',
  '',
  '### ✨ 新增',
  '',
  '- 一点二版',
  '',
].join('\n');

function manifestOf(overrides = {}) {
  return {
    name: '@t/probe',
    version: '1.0.0',
    dsh: { workbench: { unit: 'probe' } },
    ...overrides,
  };
}

function registryInfo(overrides = {}) {
  return {
    target: 'team',
    kind: 'registry',
    registry: 'https://npm.demo.test/',
    access: 'restricted',
    ...overrides,
  };
}

function indexPlanOf(overrides = {}) {
  return {
    source: { kind: 'git', url: 'https://git.example.com/market.git' },
    policy: 'artifacts-in-repo',
    policyStated: true,
    origin: 'argument',
    ...overrides,
  };
}

function factsOf(overrides = {}) {
  const manifest = overrides.manifest ?? manifestOf();
  const flags = {
    verify: false,
    dryRun: false,
    workspaceOnly: false,
    indexOnly: false,
    preflight: false,
    refresh: false,
    resume: false,
    yes: true,
    public: false,
    git: false,
    registry: undefined,
    ...(overrides.flags ?? {}),
  };
  const asked = {
    target: undefined,
    version: undefined,
    author: undefined,
    category: '',
    labels: [],
    changelogNote: '',
    changelogKind: 'changed',
    ...(overrides.asked ?? {}),
  };
  return {
    manifest,
    flags,
    asked,
    state: undefined,
    journal: undefined,
    indexPlan: undefined,
    targetInfo: undefined,
    authored: {},
    license: undefined,
    repository: undefined,
    cardTitle: undefined,
    published: [],
    versionExists: () => false,
    fingerprint: '',
    changelogText: CHANGELOG,
    registryConfigured: '',
    ...overrides,
  };
}

function planOf(overrides = {}) {
  return releasePlanOf(factsOf(overrides));
}

function kindsOf(plan) {
  return plan.steps.map((one) => one.kind);
}

describe('发布出口决策', () => {
  it('--target 优先，其次公开 / git / out / registry / 可写索引 / 已配源 / 默认 tarball', () => {
    const base = { manifest: manifestOf(), registryConfigured: '' };
    expect(releaseTargetOf({ ...base, asked: 'git', flags: { public: true } })).toBe('git');
    expect(releaseTargetOf({ ...base, asked: undefined, flags: { public: true }, indexPlan: indexPlanOf() })).toBe('public');
    expect(releaseTargetOf({ ...base, asked: undefined, flags: { git: true } })).toBe('git');
    expect(releaseTargetOf({ ...base, asked: undefined, flags: { out: '/tmp/out' } })).toBe('tarball');
    expect(releaseTargetOf({ ...base, asked: undefined, flags: { registry: 'https://npm.demo.test/' } })).toBe('team');
    expect(releaseTargetOf({ ...base, asked: undefined, flags: { registry: 'https://registry.npmjs.org' } })).toBe('public');
    expect(releaseTargetOf({ ...base, asked: undefined, flags: {}, indexPlan: indexPlanOf() })).toBe('market');
    expect(releaseTargetOf({ ...base, asked: undefined, flags: {}, registryConfigured: 'https://npm.demo.test/' })).toBe('team');
    expect(releaseTargetOf({ ...base, asked: undefined, flags: {} })).toBe('tarball');
    expect(() => releaseTargetOf({ ...base, asked: 'nope', flags: {} })).toThrow(ReleaseError);
  });
});

describe('模式与版本决策', () => {
  it('八种模式各自给出 mode / target', () => {
    const registry = { targetInfo: registryInfo(), license: 'UNLICENSED' };
    expect(planOf({ asked: { target: 'team' }, ...registry })).toMatchObject({ mode: 'publish', target: 'team' });
    expect(planOf({ asked: { target: 'team' }, ...registry, flags: { dryRun: true } })).toMatchObject({ mode: 'dry-run', target: 'team' });
    expect(planOf({ asked: { target: 'team' }, ...registry, flags: { preflight: true } })).toMatchObject({ mode: 'preflight', target: 'team' });
    expect(planOf({ asked: { target: 'team' }, ...registry, flags: { verify: true }, state: { target: 'team' } })).toMatchObject({ mode: 'verify', target: 'team' });
    expect(planOf({ asked: { target: 'local' } })).toMatchObject({ mode: 'local', target: 'local' });
    expect(planOf({ indexPlan: indexPlanOf(), flags: { refresh: true }, manifest: manifestOf({ author: 'Probe <probe@example.com>' }) })).toMatchObject({ mode: 'refresh', target: 'market' });
    expect(planOf({ asked: { target: 'team' }, ...registry, flags: { resume: true }, journal: { target: 'team', version: '1.2.0', run: { fingerprint: 'abc' } }, fingerprint: 'abc' })).toMatchObject({ mode: 'resume', target: 'team', version: '1.2.0', resumeMatchesTree: true });
    expect(planOf({ asked: { target: 'team' }, ...registry, flags: { indexOnly: true }, journal: { target: 'team', version: '1.2.0' } })).toMatchObject({ mode: 'index-only', target: 'team', version: '1.2.0' });
  });

  it('verify 版本按 --version、状态版本、清单版本依次回退', () => {
    const registry = { targetInfo: registryInfo(), license: 'UNLICENSED', flags: { verify: true } };
    expect(planOf({ ...registry, asked: { target: 'team', version: '2.0.0' }, state: { target: 'team', version: '1.5.0' } }).version).toBe('2.0.0');
    expect(planOf({ ...registry, asked: { target: 'team' }, state: { target: 'team', version: '1.5.0' } }).version).toBe('1.5.0');
    expect(planOf({ ...registry, asked: { target: 'team' }, state: { target: 'team' } }).version).toBe('1.0.0');
  });

  it('关键字按本地与市场最高中较高者起算，绝对版本受上下界与占用检查约束', () => {
    const base = { manifest: manifestOf({ version: '1.8.0' }), targetInfo: { kind: 'tarball' }, asked: { target: 'tarball' } };
    expect(planOf({ ...base, published: ['1.9.0'], asked: { target: 'tarball', version: 'minor' } }).version).toBe('1.10.0');
    expect(planOf({ ...base, asked: { target: 'tarball', version: 'minor' } }).version).toBe('1.9.0');
    expect(() => planOf({ ...base, published: ['1.9.0'], asked: { target: 'tarball', version: '1.9.0' } })).toThrow(
      '不高于市场已发布最高版本 1.9.0',
    );
    expect(() =>
      planOf({
        manifest: manifestOf({ version: '2.0.0' }),
        targetInfo: { kind: 'tarball' },
        asked: { target: 'tarball', version: '1.9.0' },
      }),
    ).toThrow('低于模块当前版本 2.0.0');
    expect(() =>
      planOf({
        targetInfo: { kind: 'tarball' },
        asked: { target: 'tarball', version: '1.2.0' },
        versionExists: (one) => one === '1.2.0',
      }),
    ).toThrow('1.2.0 已被占用');
    expect(() =>
      planOf({
        targetInfo: { kind: 'tarball' },
        asked: { target: 'tarball', version: 'next' },
      }),
    ).toThrow('--version 仅接受 patch / minor / major / x.y.z');
    expect(() =>
      planOf({
        targetInfo: { kind: 'tarball' },
        asked: { target: 'tarball' },
        versionExists: (one) => ['1.0.0', '1.0.1', '1.1.0', '2.0.0'].includes(one),
      }),
    ).toThrow('无法自动增加版本号');
  });

  it('市场事实不可得时按无已发布约束回退，非市场出口不额外失败', () => {
    const plan = planOf({
      manifest: manifestOf({ version: '1.8.0' }),
      targetInfo: { kind: 'tarball' },
      asked: { target: 'tarball', version: 'minor' },
      published: undefined,
    });
    expect(plan.version).toBe('1.9.0');
  });
});

describe('作者、清单变更集与回滚基线', () => {
  it('registry 清单按 author / license / repository / publishConfig / private / version 顺序变换', () => {
    const manifest = manifestOf({ private: true, publishConfig: { access: 'restricted' } });
    const plan = planOf({
      manifest,
      asked: { target: 'team', author: '甲 <jia@example.com>', version: '1.2.0' },
      targetInfo: registryInfo(),
      license: 'MIT',
      repository: { type: 'git', url: 'https://github.com/demo/probe.git' },
    });
    expect(plan.changes).toEqual([
      'author ← --author',
      'license → MIT',
      'repository ← git remote',
      'publishConfig → https://npm.demo.test/（restricted）',
      '移除 private',
      'version → 1.2.0',
    ]);
    expect(plan.manifest).toMatchObject({
      author: '甲 <jia@example.com>',
      license: 'MIT',
      repository: { type: 'git', url: 'https://github.com/demo/probe.git' },
      publishConfig: { access: 'restricted', registry: 'https://npm.demo.test/' },
      version: '1.2.0',
    });
    expect(plan.manifest.private).toBeUndefined();
    expect(plan.rollbackManifest).toMatchObject({
      author: '甲 <jia@example.com>',
      version: '1.0.0',
      private: true,
      publishConfig: { access: 'restricted' },
    });
    expect(plan.rollbackManifest.license).toBeUndefined();
    expect(plan.rollbackManifest.repository).toBeUndefined();
    expect(manifest.author).toBeUndefined();
    expect(manifest.version).toBe('1.0.0');
  });

  it('没写作者时从 git config 补 author，回滚基线保留作者变更', () => {
    const plan = planOf({
      targetInfo: { kind: 'tarball' },
      asked: { target: 'tarball' },
      authored: { author: 'Git <git@example.com>', change: 'author ← git config' },
    });
    expect(plan.authorChange).toBe('author ← git config');
    expect(plan.publisher).toBe('Git <git@example.com>');
    expect(plan.changes).toEqual(['author ← git config']);
    expect(plan.manifest.author).toBe('Git <git@example.com>');
    expect(plan.rollbackManifest.author).toBe('Git <git@example.com>');
    expect(plan.rollbackManifest.version).toBe('1.0.0');
  });

  it('labels / category / cardTitle 只给索引，不进 package.json', () => {
    const plan = planOf({
      indexPlan: indexPlanOf(),
      manifest: manifestOf({ author: 'Probe <probe@example.com>' }),
      cardTitle: { zh: '探针' },
      asked: { category: '工具', labels: ['发布编排', '构建状态'] },
    });
    expect(plan.labels).toEqual(['发布编排', '构建状态']);
    expect(plan.category).toBe('工具');
    expect(plan.changes).toEqual(['标签 ← 发布编排 · 构建状态', '分类 ← 工具']);
    expect(plan.manifest.dsh.workbench.market).toBeUndefined();
    expect(plan.manifest.title).toBeUndefined();
    expect(plan.marketManifest.title).toEqual({ zh: '探针' });
    expect(plan.marketManifest.dsh.workbench.market).toBeUndefined();
  });

  it('没给 labels / category 时取清单里的既有值', () => {
    const plan = planOf({
      targetInfo: { kind: 'tarball' },
      asked: { target: 'tarball' },
      manifest: manifestOf({
        dsh: { workbench: { unit: 'probe', market: { labels: ['既有'], category: '已有' } } },
      }),
    });
    expect(plan.labels).toEqual(['既有']);
    expect(plan.category).toBe('已有');
    expect(plan.changes).not.toContain('分类 ← 已有');
  });

  it('refresh 的 --author 只改作者，版本与清单其余字段不动', () => {
    const plan = planOf({
      indexPlan: indexPlanOf(),
      manifest: manifestOf({ author: '甲', version: '1.2.0' }),
      cardTitle: { zh: '新名' },
      flags: { refresh: true },
      asked: { author: '甲 <jia@example.com>' },
    });
    expect(plan.manifest.author).toBe('甲 <jia@example.com>');
    expect(plan.manifest.version).toBe('1.2.0');
    expect(plan.marketManifest.author).toBe('甲 <jia@example.com>');
    expect(plan.marketManifest.title).toEqual({ zh: '新名' });
    expect(plan.changes).toEqual(['市场元数据已刷新', 'author ← --author']);
  });
});

describe('步骤表', () => {
  it('registry 发布：所有闸与 checks 都排在 writeManifest / publish 之前', () => {
    const plan = planOf({
      asked: { target: 'team' },
      targetInfo: registryInfo(),
      license: 'UNLICENSED',
      indexPlan: indexPlanOf(),
      manifest: manifestOf({ author: 'Probe <probe@example.com>' }),
    });
    expect(kindsOf(plan)).toEqual([
      'claim',
      'changelogGate',
      'journal',
      'acceptanceGate',
      'licenseGate',
      'loginGate',
      'writeChangelog',
      'gate',
      'checks',
      'writeManifest',
      'publish',
      'verify',
      'index',
      'finish',
    ]);
    const kinds = kindsOf(plan);
    expect(kinds.indexOf('checks')).toBeLessThan(kinds.indexOf('writeManifest'));
    expect(kinds.indexOf('gate')).toBeLessThan(kinds.indexOf('publish'));
    expect(plan.steps.find((one) => one.kind === 'checks')).toMatchObject({ pack: true, runChecks: true });
  });

  it('市场发布：索引步骤先写仓库，package.json 在索引成功后写入', () => {
    const plan = planOf({
      indexPlan: indexPlanOf(),
      manifest: manifestOf({ author: 'Probe <probe@example.com>' }),
      targetInfo: { kind: 'market' },
    });
    expect(kindsOf(plan)).toEqual([
      'claim',
      'changelogGate',
      'journal',
      'acceptanceGate',
      'writeChangelog',
      'gate',
      'checks',
      'index',
      'writeManifest',
      'finish',
    ]);
    const kinds = kindsOf(plan);
    for (const gate of ['claim', 'changelogGate', 'journal', 'acceptanceGate', 'gate', 'checks']) {
      expect(kinds.indexOf(gate)).toBeLessThan(kinds.indexOf('index'));
      expect(kinds.indexOf(gate)).toBeLessThan(kinds.indexOf('writeManifest'));
    }
    expect(plan.steps.find((one) => one.kind === 'checks')).toMatchObject({ pack: true, runChecks: true });
  });

  it('tarball / git 发布也跑 runChecks，且 checks 在写盘之前', () => {
    for (const target of ['tarball', 'git']) {
      const plan = planOf({ asked: { target }, targetInfo: { kind: target } });
      expect(kindsOf(plan)).toEqual([
        'changelogGate',
        'journal',
        'acceptanceGate',
        'writeChangelog',
        'gate',
        'checks',
        'writeManifest',
        'publish',
        'verify',
        'finish',
      ]);
      expect(plan.steps.find((one) => one.kind === 'checks')).toMatchObject({ pack: true, runChecks: true });
      const kinds = kindsOf(plan);
      expect(kinds.indexOf('checks')).toBeLessThan(kinds.indexOf('writeManifest'));
      expect(kinds.indexOf('checks')).toBeLessThan(kinds.indexOf('publish'));
    }
  });

  it('dry-run 不写盘，但仍按目标跑对应检查（registry 跑 runChecks）', () => {
    const plan = planOf({
      asked: { target: 'team' },
      targetInfo: registryInfo(),
      license: 'UNLICENSED',
      flags: { dryRun: true },
    });
    expect(kindsOf(plan)).toEqual([
      'acceptanceGate',
      'licenseGate',
      'loginGate',
      'gate',
      'checks',
      'finish',
    ]);
    expect(plan.steps.find((one) => one.kind === 'checks')).toMatchObject({ pack: true, runChecks: true });
    expect(kindsOf(plan)).not.toContain('writeManifest');
    expect(kindsOf(plan)).not.toContain('writeChangelog');
    expect(kindsOf(plan)).not.toContain('index');
    expect(kindsOf(plan)).not.toContain('publish');
  });

  it('dry-run 只有 registry 跑 runChecks；market / tarball / git 不跑', () => {
    for (const target of ['tarball', 'git']) {
      const plan = planOf({ asked: { target }, targetInfo: { kind: target }, flags: { dryRun: true } });
      expect(plan.steps.find((one) => one.kind === 'checks')).toMatchObject({ pack: true, runChecks: false });
    }
    const market = planOf({
      indexPlan: indexPlanOf(),
      manifest: manifestOf({ author: 'Probe <probe@example.com>' }),
      targetInfo: { kind: 'market' },
      flags: { dryRun: true },
    });
    expect(market.steps.find((one) => one.kind === 'checks')).toMatchObject({ pack: true, runChecks: false });
  });

  it('preflight 不跑门禁、不写盘，但跑验收、许可 / 登录与预检', () => {
    const plan = planOf({
      asked: { target: 'team' },
      targetInfo: registryInfo(),
      license: 'UNLICENSED',
      flags: { preflight: true },
    });
    expect(kindsOf(plan)).toEqual([
      'changelogGate',
      'acceptanceGate',
      'licenseGate',
      'loginGate',
      'preflight',
      'finish',
    ]);
    expect(kindsOf(plan)).not.toContain('gate');
    expect(kindsOf(plan)).not.toContain('checks');
    expect(kindsOf(plan)).not.toContain('writeManifest');
  });

  it('verify 只核对，local 空操作', () => {
    const verify = planOf({
      asked: { target: 'team' },
      targetInfo: registryInfo(),
      license: 'UNLICENSED',
      flags: { verify: true },
      state: { target: 'team' },
    });
    expect(kindsOf(verify)).toEqual(['verify', 'finish']);
    const local = planOf({ asked: { target: 'local' } });
    expect(kindsOf(local)).toEqual(['finish']);
    expect(local.changes).toEqual([]);
  });

  it('refresh 只刷新元数据，--author 的写入排在 refresh 之后', () => {
    const plain = planOf({
      indexPlan: indexPlanOf(),
      manifest: manifestOf({ author: 'Probe <probe@example.com>' }),
      flags: { refresh: true },
    });
    expect(kindsOf(plain)).toEqual(['claim', 'refresh', 'finish']);
    const withAuthor = planOf({
      indexPlan: indexPlanOf(),
      manifest: manifestOf({ author: '甲' }),
      flags: { refresh: true },
      asked: { author: '甲 <jia@example.com>' },
    });
    expect(kindsOf(withAuthor)).toEqual(['claim', 'refresh', 'writeManifest', 'finish']);
    const kinds = kindsOf(withAuthor);
    expect(kinds.indexOf('writeManifest')).toBeGreaterThan(kinds.indexOf('refresh'));
  });

  it('index-only 用冻结版本，没有 writeManifest', () => {
    const plan = planOf({
      indexPlan: indexPlanOf(),
      manifest: manifestOf({ author: 'Probe <probe@example.com>' }),
      flags: { indexOnly: true },
      journal: { target: 'market', version: '1.2.0', run: { fingerprint: 'abc' } },
    });
    expect(plan.version).toBe('1.2.0');
    expect(kindsOf(plan)).toEqual(['claim', 'checks', 'index', 'finish']);
    expect(plan.resumeMatchesTree).toBe(true);
    expect(plan.steps.find((one) => one.kind === 'checks')).toMatchObject({ runChecks: false });
  });

  it('resume 指纹一致时跳过门禁与 runChecks，冻结版本与 journal 一致', () => {
    const plan = planOf({
      asked: { target: 'team' },
      targetInfo: registryInfo(),
      license: 'UNLICENSED',
      flags: { resume: true },
      journal: { target: 'team', version: '1.2.0', run: { fingerprint: 'abc' } },
      fingerprint: 'abc',
    });
    expect(plan.version).toBe('1.2.0');
    expect(plan.resumeMatchesTree).toBe(true);
    expect(kindsOf(plan)).toEqual([
      'changelogGate',
      'journal',
      'licenseGate',
      'loginGate',
      'writeChangelog',
      'checks',
      'writeManifest',
      'publish',
      'verify',
      'finish',
    ]);
    expect(plan.steps.find((one) => one.kind === 'checks')).toMatchObject({ runChecks: false });
  });

  it('tarball / git resume：指纹一致跳过 runChecks，树变了补跑', () => {
    for (const target of ['tarball', 'git']) {
      const matched = planOf({
        asked: { target },
        targetInfo: { kind: target },
        flags: { resume: true },
        journal: { target, version: '1.2.0', run: { fingerprint: 'abc' } },
        fingerprint: 'abc',
      });
      expect(matched.resumeMatchesTree).toBe(true);
      expect(matched.steps.find((one) => one.kind === 'checks')).toMatchObject({ runChecks: false });
      const changed = planOf({
        asked: { target },
        targetInfo: { kind: target },
        flags: { resume: true },
        journal: { target, version: '1.2.0', run: { fingerprint: 'abc' } },
        fingerprint: 'other',
      });
      expect(changed.resumeMatchesTree).toBe(false);
      expect(changed.steps.find((one) => one.kind === 'checks')).toMatchObject({ runChecks: true });
    }
  });

  it('resume 树变了时 registry / market / tarball / git 都补跑 runChecks', () => {
    const cases = [
      {
        asked: { target: 'team' },
        targetInfo: registryInfo(),
        license: 'UNLICENSED',
        journal: { target: 'team', version: '1.2.0', run: { fingerprint: 'abc' } },
      },
      {
        indexPlan: indexPlanOf(),
        manifest: manifestOf({ author: 'Probe <probe@example.com>' }),
        targetInfo: { kind: 'market' },
        journal: { target: 'market', version: '1.2.0', run: { fingerprint: 'abc' } },
      },
      {
        asked: { target: 'tarball' },
        targetInfo: { kind: 'tarball' },
        journal: { target: 'tarball', version: '1.2.0', run: { fingerprint: 'abc' } },
      },
      {
        asked: { target: 'git' },
        targetInfo: { kind: 'git' },
        journal: { target: 'git', version: '1.2.0', run: { fingerprint: 'abc' } },
      },
    ];
    for (const one of cases) {
      const plan = planOf({ ...one, flags: { resume: true }, fingerprint: 'other' });
      expect(plan.resumeMatchesTree).toBe(false);
      expect(plan.steps.find((step) => step.kind === 'checks')).toMatchObject({ runChecks: true });
    }
  });

  it('workspace-only 停在写版本号之后，不发布也不核验', () => {
    const plan = planOf({
      asked: { target: 'team' },
      targetInfo: registryInfo(),
      license: 'UNLICENSED',
      flags: { workspaceOnly: true },
    });
    expect(kindsOf(plan)).toEqual([
      'changelogGate',
      'journal',
      'acceptanceGate',
      'licenseGate',
      'loginGate',
      'writeChangelog',
      'gate',
      'checks',
      'writeManifest',
      'finish',
    ]);
    expect(plan.workspaceOnly).toBe(true);
  });

  it('状态里的版本已经发布时只核验，不重写版本', () => {
    const plan = planOf({
      asked: { target: 'team' },
      targetInfo: registryInfo(),
      license: 'UNLICENSED',
      state: { target: 'team', name: '@t/probe', version: '1.0.0', status: 'published' },
    });
    expect(kindsOf(plan)).toEqual(['changelogGate', 'journal', 'verify', 'finish']);
    expect(plan.changes).toEqual([]);
    expect(plan.version).toBe('1.0.0');
  });
});

describe('计划拒绝非法输入', () => {
  it('无写索引、refresh 组合与市场认领条件按既有错误类型拒绝', () => {
    expect(() => planOf({ indexPlan: indexPlanOf(), flags: { refresh: true, dryRun: true } })).toThrow(
      '--refresh 不支持预览',
    );
    expect(() =>
      planOf({
        targetInfo: { kind: 'tarball' },
        asked: { target: 'tarball' },
        flags: { refresh: true },
      }),
    ).toThrow('--refresh 仅对市场索引有效');
    expect(() =>
      planOf({
        indexPlan: indexPlanOf(),
        flags: { refresh: true },
        manifest: manifestOf({ author: 'Probe <probe@example.com>' }),
      }),
    ).not.toThrow();
    expect(() =>
      planOf({
        asked: { target: 'market' },
        manifest: manifestOf({ author: 'Probe <probe@example.com>' }),
      }),
    ).toThrow('没有可写的 git 模块来源');
    expect(() =>
      planOf({
        asked: { target: 'market' },
        indexPlan: indexPlanOf({ policy: 'catalog-only', policyStated: true }),
        manifest: manifestOf({ author: 'Probe <probe@example.com>' }),
      }),
    ).toThrow('该模块来源是 catalog-only');
    expect(() =>
      planOf({
        asked: { target: 'market' },
        indexPlan: indexPlanOf({ policy: 'catalog-only', policyStated: false, origin: 'argument' }),
        manifest: manifestOf({ author: 'Probe <probe@example.com>' }),
      }),
    ).toThrow(NeedsUser);
    expect(() => planOf({ indexPlan: indexPlanOf() })).toThrow('名字要有主人');
  });
});
