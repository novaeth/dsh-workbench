import { describe, expect, it } from 'vitest';
import type { PublishPreview } from '@dsh-workbench/shared/contract/protocol/market-index';
import {
  publishAuthorOf,
  publishCoordinateOf,
  publishRequestOf,
  releaseArgvOf,
} from '../publish/publish-request';

function requestOf(raw: unknown) {
  const result = publishRequestOf(raw);
  if (!result.ok) throw new Error(result.problem);
  return result.request;
}

describe('publishRequestOf：一次发布带着哪些参数', () => {
  it('全给时原样读出来；没给的是空串 / false', () => {
    const request = requestOf({
      unit: 'demo',
      target: 'market',
      source: 'team',
      version: 'minor',
      license: 'MIT',
      changelogNote: '一条',
      changelogType: 'fixed',
      labels: ['发布编排', '构建状态'],
      category: '任务与协作',
      author: '陈康 <kang@example.com>',
      verify: true,
      resume: true,
      refresh: false,
    });

    expect(request).toEqual({
      target: 'market',
      source: 'team',
      version: 'minor',
      license: 'MIT',
      changelogNote: '一条',
      changelogType: 'fixed',
      labels: ['发布编排', '构建状态'],
      category: '任务与协作',
      author: '陈康 <kang@example.com>',
      verify: true,
      resume: true,
      refresh: false,
    });
    expect(requestOf({ unit: 'demo' })).toEqual({
      target: '',
      source: '',
      version: '',
      license: '',
      changelogNote: '',
      changelogType: '',
      labels: [],
      category: '',
      author: '',
      verify: false,
      resume: false,
      refresh: false,
    });
  });

  it('refresh 读成 true；target 空或 market、version 空合法', () => {
    expect(requestOf({ refresh: true })).toMatchObject({ target: '', version: '', refresh: true });
    expect(requestOf({ target: 'market', refresh: true })).toMatchObject({
      target: 'market',
      version: '',
      refresh: true,
    });
  });

  it('标签：去重、trim；超过两个 / 空串 / 换行当场拒', () => {
    expect(requestOf({ labels: [' 甲 ', '甲'] }).labels).toEqual(['甲']);
    expect(publishRequestOf({ labels: ['一', '二', '三'] })).toEqual({
      ok: false,
      problem: '标签最多两个（收到 3 个）；挑选最能说明模块用途的',
    });
    expect(publishRequestOf({ labels: [''] })).toEqual({
      ok: false,
      problem: '标签是 1–2 个短词：每项一行非空文字',
    });
    expect(publishRequestOf({ labels: ['一\n二'] })).toEqual({
      ok: false,
      problem: '标签是 1–2 个短词：每项一行非空文字',
    });
    expect(publishRequestOf({ labels: [1] })).toEqual({
      ok: false,
      problem: '标签是 1–2 个短词：每项一行非空文字',
    });
    expect(publishRequestOf({ labels: [] })).toEqual({
      ok: true,
      request: {
        target: '',
        source: '',
        version: '',
        license: '',
        changelogNote: '',
        changelogType: '',
        labels: [],
        category: '',
        author: '',
        verify: false,
        resume: false,
        refresh: false,
      },
    });
  });

  it('分类含换行：返回同一份请求问题，不等到执行期', () => {
    expect(publishRequestOf({ category: '任务\n协作' })).toEqual({
      ok: false,
      problem: '分类只接受一个短词，不能包含换行。',
    });
  });

  it('请求级规则：local 组合、刷新出口与版本、非市场 source 冲突', () => {
    expect(publishRequestOf({ target: 'local', verify: true })).toEqual({
      ok: false,
      problem: 'target=local 不能和 refresh / verify 一起用：留在本机既没有元数据可刷，也没有可核验的发布。',
    });
    expect(publishRequestOf({ target: 'local', refresh: true })).toEqual({
      ok: false,
      problem: 'target=local 不能和 refresh / verify 一起用：留在本机既没有元数据可刷，也没有可核验的发布。',
    });
    expect(publishRequestOf({ target: 'team', refresh: true })).toEqual({
      ok: false,
      problem: '刷新只对模块市场：target 只能空（按市场）或 market，其余出口不支持 refresh。',
    });
    expect(publishRequestOf({ target: 'market', refresh: true, version: '0.2.0' })).toEqual({
      ok: false,
      problem: '刷新市场元数据不接受 version：它不升版本、不重发产物。去掉 version 再来一次。',
    });
    expect(publishRequestOf({ target: 'team', source: 'team' })).toEqual({
      ok: false,
      problem: 'source 只用于模块市场：其他出口不接受 source，不能静默写索引。',
    });
  });
});

describe('publishCoordinateOf：默认坐标只看预览事实', () => {
  const marketPreview = (sourceId?: string): PublishPreview => {
    const market = {
      url: 'https://market.example.test/index.git',
      indexPath: 'plugins',
      artifactPath: 'artifacts',
      files: ['dist'],
      ...(sourceId === undefined ? {} : { sourceId }),
    };
    return { name: '@t/demo', version: '0.1.0', market };
  };

  it('market / team / tarball 三种默认出口', () => {
    expect(publishCoordinateOf(marketPreview('team'))).toEqual({ target: 'market', source: 'team' });
    expect(publishCoordinateOf(marketPreview())).toEqual({ target: 'market' });
    expect(publishCoordinateOf({ name: '@t/demo', version: '0.1.0', registry: 'https://npm.example/' })).toEqual({
      target: 'team',
    });
    expect(publishCoordinateOf({ name: '@t/demo', version: '0.1.0' })).toEqual({ target: 'tarball' });
    expect(publishCoordinateOf(null)).toEqual({ target: 'tarball' });
  });

  it('显式 target 与 refresh 优先；非市场出口不带来源', () => {
    expect(publishCoordinateOf(marketPreview('team'), { target: 'git' })).toEqual({ target: 'git' });
    expect(publishCoordinateOf(marketPreview('team'), { refresh: true })).toEqual({
      target: 'market',
      source: 'team',
    });
    expect(
      publishCoordinateOf(
        { name: '@t/demo', version: '0.1.0', registry: 'https://npm.example/' },
        { target: 'market' },
      ),
    ).toEqual({ target: 'market' });
  });
});

describe('releaseArgvOf：发布与预检共用一份命令拼装', () => {
  const request = {
    target: 'team',
    source: 'team',
    version: 'patch',
    license: 'MIT',
    changelogNote: '一条',
    changelogType: 'added',
    labels: ['甲'],
    category: '分类',
    author: '',
    verify: false,
    resume: true,
    refresh: true,
  } as const;

  it('发布：--yes，把每个参数都带上', () => {
    const argv = releaseArgvOf('/bin/dsh-wb-module', '/w/module', request, 'Ada', 'publish');

    expect(argv.slice(0, 5)).toEqual(['/bin/dsh-wb-module', 'release', '--cwd', '/w/module', '--json']);
    const flags = [
      '--yes',
      '--resume',
      '--target',
      'team',
      '--index-source',
      '--version',
      'patch',
      '--license',
      '--author',
      'Ada',
      '--changelog-note',
      '--label',
      '--category',
      '--refresh',
    ];
    for (const part of flags) expect(argv).toContain(part);
    expect(argv).not.toContain('--preflight');
  });

  it('verify：换成 --verify，不传 --yes', () => {
    const argv = releaseArgvOf('/bin/dsh-wb-module', '/w/module', { ...request, verify: true }, '', 'publish');

    expect(argv).toContain('--verify');
    expect(argv).not.toContain('--yes');
    expect(argv).not.toContain('--author');
  });

  it('预检：换成 --preflight，同样不传 --yes', () => {
    const argv = releaseArgvOf('/bin/dsh-wb-module', '/w/module', request, 'Ada', 'preflight');

    expect(argv).toContain('--preflight');
    expect(argv).not.toContain('--yes');
    expect(argv).toContain('--author');
  });
});

describe('publishAuthorOf：这次发布用哪个署名', () => {
  const request = requestOf({ unit: 'demo' });
  const none = () => null;
  const hint = async () => '推断的署名';

  it('参数里的署名最优先；verify / local 不推断', async () => {
    expect(await publishAuthorOf({ ...request, author: '点名的' }, none, hint, '/w', 'demo')).toBe('点名的');
    expect(await publishAuthorOf({ ...request, verify: true }, none, hint, '/w', 'demo')).toBe('');
    expect(await publishAuthorOf({ ...request, target: 'local' }, none, hint, '/w', 'demo')).toBe('');
  });

  it('模块自己写了署名：不推断、也不额外传 --author', async () => {
    const previewOf = () => ({
      name: '@demo/probe',
      version: '0.1.0',
      author: '模块里写的',
      changelog: { version: '0.1.0', missing: true },
    });

    expect(await publishAuthorOf(request, previewOf, hint, '/w', 'demo')).toBe('');
  });

  it('都没有才推断；推断不到就是空（由 release 报缺署名）', async () => {
    expect(await publishAuthorOf(request, () => null, hint, '/w', 'demo')).toBe('推断的署名');
    expect(await publishAuthorOf(request, () => null, async () => undefined, '/w', 'demo')).toBe('');
  });
});
