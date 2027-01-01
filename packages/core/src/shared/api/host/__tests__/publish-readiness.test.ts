import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { publishReadinessOf } from '../publish/publish-readiness';
import { snapshotOf } from './publish-fixtures';

describe('就绪查询：假文件 / 假市场事实喂进去一份结论', () => {
  const deps = {
    modulesOf: () => [{ unit: 'demo', dir: join('/w', 'demo') }],
    readFile: (file: string) =>
      file === join('/w', 'demo', 'package.json')
        ? JSON.stringify({
            name: '@t/demo',
            version: '1.2.0',
            author: 'Ada',
            publishConfig: { registry: 'https://r.example/' },
            dsh: { workbench: { market: { labels: ['交付', '看板'], category: '任务与协作' } } },
          })
        : file === join('/w', 'demo', 'CHANGELOG.md')
          ? '# 更新日志\n\n## 1.2.0\n- 已有条目\n'
          : undefined,
    fileExists: () => false,
    designOf: () => ({ acceptance: [{ checked: true }, { checked: false }], acceptedAt: '2026-12-01' }),
    sourcesOf: () => snapshotOf([], null),
  };

  it('作者 / 版本 / 标签 / 分类 / 验收 / 更新日志 / 仓库都收在一份结论里', () => {
    const readiness = publishReadinessOf({ root: '/w', unit: 'demo', version: 'minor' }, deps);
    expect(readiness).toMatchObject({
      name: '@t/demo',
      registry: 'https://r.example/',
      labels: ['交付', '看板'],
      category: '任务与协作',
      author: 'Ada',
      acceptance: { checked: 1, total: 2, acceptedAt: '2026-12-01' },
      changelog: { version: '1.3.0', missing: true },
      version: { localVersion: '1.2.0', asked: 'minor', target: '1.3.0' },
    });
  });

  it('给了 changelogNote：更新日志结论带 pending 与将要写入的那一段', () => {
    const readiness = publishReadinessOf(
      { root: '/w', unit: 'demo', version: '1.3.0', changelog: '一条', changelogType: 'fixed' },
      deps,
    );
    expect(readiness?.changelog).toMatchObject({ version: '1.3.0', pending: true });
    expect(readiness?.changelog.text).toContain('一条');
  });

  it('没有模块 / 清单读不动 / 缺名或版本 → null', () => {
    expect(publishReadinessOf({ root: '/w', unit: 'nope' }, deps)).toBeNull();
    expect(publishReadinessOf({ root: null, unit: 'demo' }, deps)).toBeNull();
    expect(
      publishReadinessOf({ root: '/w', unit: 'demo' }, { ...deps, readFile: () => undefined }),
    ).toBeNull();
    expect(
      publishReadinessOf(
        { root: '/w', unit: 'demo' },
        { ...deps, readFile: () => JSON.stringify({ name: '@t/demo' }) },
      ),
    ).toBeNull();
  });
});
