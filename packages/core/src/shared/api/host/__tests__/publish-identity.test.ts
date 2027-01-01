import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { inferredAuthorOf } from '../publish/publish-identity';
import { SOURCE, gitOf, indexWithAuthor, manifestOf, modulesOf, snapshotOf } from './publish-fixtures';

describe('发布就绪：作者来源矩阵', () => {
  it('清单作者优先：不去问市场、同工坊与 git', async () => {
    const git = gitOf({});
    const deps = { modulesOf, readFile: () => manifestOf('Ada <ada@example.com>') };
    expect(await inferredAuthorOf('/w', 'demo', git.run, deps)).toBe('Ada <ada@example.com>');
    expect(git.calls).toEqual([]);
  });

  it('清单没写作者：市场里上次的 author 排第一（盖过同工坊）', async () => {
    const git = gitOf({});
    const deps = {
      modulesOf: () => [
        { unit: 'demo', dir: join('/w', 'demo') },
        { unit: 'sibling', dir: join('/w', 'sibling') },
      ],
      readFile: (file: string) =>
        file === join('/w', 'sibling', 'package.json') ? manifestOf('Sibling') : manifestOf(),
      sourcesOf: () => snapshotOf([SOURCE], 'team'),
      marketOf: () => ({ indexPath: '/wb/idx.json', index: indexWithAuthor('Market Author') }),
    };
    expect(await inferredAuthorOf('/w', 'demo', git.run, deps)).toBe('Market Author');
    expect(git.calls).toEqual([]);
  });

  it('市场没有这个模块：用同工坊里唯一的那个作者', async () => {
    const git = gitOf({});
    const deps = {
      modulesOf: () => [
        { unit: 'demo', dir: join('/w', 'demo') },
        { unit: 'sibling', dir: join('/w', 'sibling') },
      ],
      readFile: (file: string) =>
        file === join('/w', 'sibling', 'package.json') ? manifestOf('Sibling') : manifestOf(),
      sourcesOf: () => snapshotOf([SOURCE], 'team'),
      marketOf: () => ({ indexPath: '/wb/idx.json', index: indexWithAuthor('') }),
    };
    expect(await inferredAuthorOf('/w', 'demo', git.run, deps)).toBe('Sibling');
  });

  it('同工坊作者不唯一：退回本机 git 身份，再退回最近提交作者', async () => {
    const deps = {
      modulesOf: () => [
        { unit: 'demo', dir: join('/w', 'demo') },
        { unit: 'a', dir: join('/w', 'a') },
        { unit: 'b', dir: join('/w', 'b') },
      ],
      readFile: (file: string) =>
        file === join('/w', 'a', 'package.json')
          ? manifestOf('A')
          : file === join('/w', 'b', 'package.json')
            ? manifestOf('B')
            : manifestOf(),
      sourcesOf: () => snapshotOf([], null),
    };
    const configured = gitOf({ 'config user.name': '陈康', 'config user.email': 'kang@example.com' });
    expect(await inferredAuthorOf('/w', 'demo', configured.run, deps)).toBe('陈康 <kang@example.com>');
    const committed = gitOf({ 'log -1 --format=%an <%ae>': '提交的人 <c@example.com>' });
    expect(await inferredAuthorOf('/w', 'demo', committed.run, deps)).toBe('提交的人 <c@example.com>');
  });
});
