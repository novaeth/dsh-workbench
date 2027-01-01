import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  MarketIndexError,
  artifactPushErrorOf,
  claimBlockOf,
  failureEnvelopeOf,
  indexEntryOf,
  indexPlanFromArgument,
  indexPlanFromSources,
  indexPushErrorOf,
  initPushErrorOf,
  mergeEntryLabels,
  pushVerifyErrorOf,
  refreshMetaOf,
  upsertIndexEntry,
  versionRecordOf,
} from '../market-index-rules.mjs';

const publishable = (id, extra = {}) => ({
  id,
  label: id,
  kind: 'git',
  url: `https://git.example.com/${id}/market.git`,
  policy: 'artifacts-in-repo',
  ...extra,
});

const archive = {
  id: 'web',
  label: 'web',
  kind: 'http',
  url: 'https://example.com/market.json',
};

const MANIFEST = {
  name: '@demo/box',
  title: { zh: '盒子', en: 'Box' },
  description: 'box',
  author: { name: 'Alice' },
  homepage: 'https://example.com/box',
  engines: { dsh: '^0.4.0' },
  dsh: { workbench: { unit: 'box', market: { labels: ['工具'], category: '效率' } } },
};

const RECORD = {
  version: '1.0.0',
  publishTimestamp: 1760000000,
  source: { type: 'npm', registry: 'https://npm.example.com/' },
};

describe('索引计划纯规则', () => {
  it('来源配置返回计划或结构化拒绝码：不存在 / 只读 / 多来源', () => {
    const payload = { sources: [archive, publishable('team'), publishable('pub')], selected: 'gone' };
    const missing = indexPlanFromSources(payload, { indexSource: 'nope' });
    expect(missing).toEqual({
      ok: false,
      code: 'index-write',
      message: '没有这个模块来源：nope。现有的：web、team、pub',
    });
    expect(indexPlanFromSources(payload, { indexSource: 'web' })).toMatchObject({
      ok: false,
      code: 'index-write',
      message: expect.stringContaining('http 地址'),
    });
    expect(indexPlanFromSources(payload, { indexSource: '' })).toMatchObject({
      ok: false,
      code: 'index-write',
      message: '有多个可发布的模块来源（team、pub）—— 请用 --index-source 指定发布到哪一个',
    });
  });

  it('来源计划带出 sourceId 与 policy，命令行选项优先且不把兜底当显式声明', () => {
    const payload = { sources: [publishable('team', { policy: undefined })], selected: 'team' };
    const plan = indexPlanFromSources(payload, {}).plan;
    expect(plan).toMatchObject({
      source: { kind: 'git', url: 'https://git.example.com/team/market.git' },
      policy: 'catalog-only',
      policyStated: false,
      origin: 'sources',
      sourceId: 'team',
    });
    const stated = indexPlanFromSources(payload, { indexPolicy: 'artifacts-in-repo' }).plan;
    expect(stated).toMatchObject({ policy: 'artifacts-in-repo', policyStated: true });
    const picked = indexPlanFromSources({ sources: [publishable('read', { policy: 'catalog-only' })] }, {
      indexSource: 'read',
      indexRef: 'main',
      indexPath: 'pages',
    }).plan;
    expect(picked).toMatchObject({
      source: { ref: 'main', path: 'pages' },
      policy: 'catalog-only',
      sourceId: 'read',
    });
    expect(indexPlanFromSources({ sources: [] }, {})).toEqual({ ok: true, plan: undefined });
  });

  it('目录 / git 地址入参由观测值裁决，不自己读盘或执行 git', () => {
    const byDir = indexPlanFromArgument({
      asked: '/tmp/idx',
      resolvedPath: '/tmp/idx',
      isDirectory: true,
      remoteUrl: 'https://git.example.com/market.git',
      cli: { indexPolicy: undefined },
    });
    expect(byDir).toMatchObject({
      ok: true,
      plan: {
        source: { url: 'https://git.example.com/market.git', localPath: resolve('/tmp/idx') },
        policy: 'artifacts-in-repo',
        origin: 'argument',
      },
    });
    const badDir = indexPlanFromArgument({
      asked: '/tmp/idx',
      resolvedPath: '/tmp/idx',
      isDirectory: true,
      remoteUrl: 'not a url',
      cli: {},
    });
    expect(badDir).toEqual({
      ok: false,
      code: 'index-write',
      message: '--index 指向的目录不是 git 仓库或没有 origin：/tmp/idx',
    });
    expect(indexPlanFromArgument({
      asked: 'not a url',
      resolvedPath: '/cwd/not a url',
      isDirectory: false,
      cli: {},
    })).toEqual({
      ok: false,
      code: 'index-write',
      message: '--index 仅接受 none / 目录 / git 地址（收到「not a url」）',
    });
    expect(indexPlanFromArgument({
      asked: 'https://git.example.com/market.git',
      resolvedPath: '/cwd/x',
      isDirectory: false,
      cli: {},
    })).toMatchObject({ ok: true, plan: { policy: 'catalog-only', origin: 'argument' } });
  });
});

describe('索引条目合并纯规则', () => {
  it('新条目带 owner / meta / 版本记录，labels 与 category 覆盖后不共享旧对象', () => {
    const entry = indexEntryOf({ manifest: MANIFEST, version: '1.0.0', source: { type: 'npm' }, at: 1760000000000 });
    expect(entry).toMatchObject({
      name: '@demo/box',
      owner: 'Alice',
      title: { zh: '盒子', en: 'Box' },
      versions: [{ version: '1.0.0', publishTimestamp: 1760000000, engines: { dsh: '^0.4.0' } }],
    });
    const merged = mergeEntryLabels(entry, ['工具', '新']);
    expect(merged.metadata.labels).toEqual(['工具', '新']);
    expect(entry.metadata.labels).toEqual(['工具']);
    expect(mergeEntryLabels(entry, ['工具'])).toBe(entry);
  });

  it('已有条目追加版本按降序排；metadata 开关决定覆盖与保留 owner', () => {
    const current = {
      name: '@demo/box',
      owner: 'Alice',
      title: { zh: '旧盒', en: 'Old' },
      versions: [RECORD],
      metadata: { labels: ['旧'], category: '旧类' },
    };
    const nextRecord = { ...RECORD, version: '1.2.0' };
    const kept = upsertIndexEntry({
      current,
      manifest: MANIFEST,
      versionRecord: nextRecord,
      metadata: false,
      labels: undefined,
      category: undefined,
    });
    expect(kept.title).toEqual({ zh: '旧盒', en: 'Old' });
    expect(kept.versions.map((one) => one.version)).toEqual(['1.2.0', '1.0.0']);
    const replaced = upsertIndexEntry({
      current,
      manifest: MANIFEST,
      versionRecord: nextRecord,
      metadata: true,
      labels: ['新标签'],
      category: '新类',
    });
    expect(replaced.owner).toBe('Alice');
    expect(replaced.title).toEqual({ zh: '盒子', en: 'Box' });
    expect(replaced.metadata.labels).toEqual(['新标签']);
    expect(replaced.metadata.category).toBe('新类');
  });

  it('刷新元数据保留未指定的标签与分类，显式空值才删除', () => {
    const existing = {
      name: '@demo/box',
      metadata: { labels: ['保留'], category: '保留类' },
    };
    const kept = refreshMetaOf({ existing, manifest: MANIFEST, labels: undefined, category: undefined });
    expect(kept.metadata).toMatchObject({ labels: ['保留'], category: '保留类' });
    const cleared = refreshMetaOf({ existing: { name: '@demo/box' }, manifest: MANIFEST, labels: [], category: '' });
    expect(cleared.metadata.labels).toBeUndefined();
    expect(cleared.metadata.category).toBeUndefined();
  });

  it('版本记录缺 engines.dsh 时省略字段', () => {
    expect(versionRecordOf({ manifest: { name: '@demo/box' }, version: '1.0.0', source: { type: 'npm' }, at: 1500 }))
      .toEqual({ version: '1.0.0', publishTimestamp: 1, source: { type: 'npm' } });
  });
});

describe('失败信封与阶段文案纯规则', () => {
  it('推送失败按动作与 code 生成结构化错误', () => {
    const artifact = artifactPushErrorOf({
      workdir: '/w',
      branch: 'main',
      code: 'git-market-protected',
      reason: '受保护',
      sha: 'abc1234',
    });
    expect(artifact).toBeInstanceOf(MarketIndexError);
    expect(artifact).toMatchObject({
      step: 'git-market-protected',
      message: '产物提交无法推送（分支保护或权限）：本地 commit abc1234；完成合并或授予权限后请告知，以便补充索引。受保护',
      command: 'git -C /w push origin HEAD:refs/heads/main',
    });
    expect(indexPushErrorOf({ code: 'git-auth', reason: '没权限', sha: 's1' }).message)
      .toBe('模块已进入仓库、索引未更新（本地 commit s1）：没权限');
    expect(indexPushErrorOf({ code: 'git-market-rewritten', reason: '历史变了', sha: 's1' }).message).toBe('历史变了');
    expect(initPushErrorOf({ workdir: '/w', branch: 'dev', code: 'git-auth', reason: '拒绝' })).toMatchObject({
      message: '初始化提交无法推送：拒绝',
      command: 'git -C /w push origin HEAD:refs/heads/dev',
    });
  });

  it('远端核对失败区分 update / refresh / init 与策略，并截短 sha', () => {
    const long = 'a'.repeat(40);
    const short = 'b'.repeat(40);
    expect(pushVerifyErrorOf({
      action: 'update',
      policy: 'artifacts-in-repo',
      branch: 'main',
      remoteHead: long,
      headSha: short,
    }).message).toBe('两个 commit 未能全部推送：远端 main 是 aaaaaaa，本地是 bbbbbbb');
    expect(pushVerifyErrorOf({
      action: 'update',
      policy: 'catalog-only',
      branch: 'main',
      remoteHead: long,
      headSha: short,
    }).message).toBe('索引提交未能推送：远端 main 是 aaaaaaa，本地是 bbbbbbb');
    expect(pushVerifyErrorOf({
      action: 'refresh',
      branch: 'main',
      remoteHead: long,
      headSha: short,
    }).message).toBe('索引未能推送：远端 main 是 aaaaaaa，本地是 bbbbbbb');
    expect(pushVerifyErrorOf({
      action: 'init',
      branch: 'main',
      remoteHead: long,
      headSha: short,
    }).message).toBe('初始化提交未能推送：远端 main 是 aaaaaaa，本地是 bbbbbbb');
  });


  it('claimBlockOf 只拦 conflict / unit-taken / path-taken，其余状态放行', () => {
    expect(claimBlockOf({ state: 'new' }, '@demo/a', 'a')).toBeUndefined();
    expect(claimBlockOf({ state: 'owned', owner: '甲' }, '@demo/a', 'a')).toBeUndefined();
    expect(claimBlockOf({ state: 'unowned' }, '@demo/a', 'a')).toBeUndefined();
    expect(claimBlockOf({ state: 'unknown' }, '@demo/a', 'a')).toBeUndefined();
    expect(claimBlockOf({ state: 'unit-taken', entry: '@demo/b' }, '@demo/a', 'a')).toContain('@demo/b');
    expect(claimBlockOf({ state: 'path-taken', entry: '@demo/b' }, '@demo/a', 'a')).toContain('@demo/b');
    expect(claimBlockOf({ state: 'conflict', owner: '甲' }, '@demo/a', 'a')).toContain('甲');
    expect(() => claimBlockOf({ state: 'mystery' }, '@demo/a', 'a')).toThrow('未知的 claim 状态');
  });

  it('失败信封只给 MarketIndexError 带 code，其它错误照实给 reason', () => {
    expect(failureEnvelopeOf(new MarketIndexError('坏了', 'git-auth'), { url: 'u' }, 'index')).toEqual({
      url: 'u',
      updated: false,
      phase: 'index',
      code: 'git-auth',
      reason: '坏了',
    });
    expect(failureEnvelopeOf(new Error('普通错误'), { entry: 'x' }, 'start')).toEqual({
      entry: 'x',
      updated: false,
      phase: 'start',
      code: undefined,
      reason: '普通错误',
    });
    expect(failureEnvelopeOf('文本错误', {}, 'artifacts').reason).toBe('文本错误');
  });
});
