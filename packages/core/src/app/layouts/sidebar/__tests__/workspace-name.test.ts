import { describe, expect, it } from 'vitest';
import {
  basenameOf,
  displayNameOf,
  matchWorkspaces,
  workspaceTooltipOf,
} from '../workspace-state/workspace-name';

const at = (path: string, title?: string) => ({ path, title: title ?? basenameOf(path) });
const ws = (workspaceId: string, path: string, title?: string, environmentId = 'env') => ({
  workspaceId,
  defaultEnvironmentId: environmentId,
  path,
  title: title ?? basenameOf(path),
});
const env = (environmentId: string, folders: readonly string[]) => ({
  environmentId,
  resources: folders.map((path) => ({ kind: 'dir', path })),
});

describe('basenameOf', () => {
  it('取最后一段', () => {
    expect(basenameOf('/Users/you/项目/dsh-workbench')).toBe('dsh-workbench');
  });

  it('忽略结尾斜杠', () => {
    expect(basenameOf('/a/b/c/')).toBe('c');
    expect(basenameOf('relative/dir/')).toBe('dir');
  });

  it('没有段时返回自己或空', () => {
    expect(basenameOf('/')).toBe('');
    expect(basenameOf('')).toBe('');
    expect(basenameOf('solo')).toBe('solo');
  });

  it('认 windows 分隔符', () => {
    expect(basenameOf('C:\\work\\repo')).toBe('repo');
    expect(basenameOf('C:\\work\\repo\\')).toBe('repo');
  });
});

describe('displayNameOf（目录名为主标签，别名作备注）', () => {
  it('title 就是目录名时不显示别名备注', () => {
    expect(displayNameOf(at('/a/dsh-workbench'))).toEqual({ dir: 'dsh-workbench', name: '' });
  });

  it('title 与目录名不同时当备注别名，主标签仍是目录名', () => {
    expect(displayNameOf(at('/a/dsh-workbench', '工作台外壳'))).toEqual({
      dir: 'dsh-workbench',
      name: '工作台外壳',
    });
  });

  it('默认工作区哨兵值不算别名', () => {
    expect(displayNameOf({ path: '/a/dsh-workbench', title: 'default-workspace' }).name).toBe('');
  });

  it('默认工作区的本地名称放在备注里，主标签仍是目录名', () => {
    expect(displayNameOf({ path: '/a/default-workspace', title: 'default-workspace' }, '默认工作区')).toEqual({
      dir: 'default-workspace',
      name: '默认工作区',
    });
    expect(displayNameOf({ path: '/a/default-workspace', title: '我的默认' }, '默认工作区')).toEqual({
      dir: 'default-workspace',
      name: '我的默认',
    });
    expect(displayNameOf({ path: '/a/默认工作区', title: 'default-workspace' }, '默认工作区')).toEqual({
      dir: '默认工作区',
      name: '',
    });
  });

  it('空白 title 不算别名', () => {
    expect(displayNameOf({ path: '/a/x', title: '   ' }).name).toBe('');
  });

  it('根路径退回路径自己当目录名', () => {
    expect(displayNameOf({ path: '/', title: '/' })).toEqual({ dir: '/', name: '' });
  });
});

describe('matchWorkspaces', () => {
  const items = [
    at('/Users/you/项目/个人项目/dsh-workbench', '工作台外壳'),
    at('/Users/you/项目/个人项目/modules-repo', '面板模块仓'),
    at('/Users/you/项目/个人项目/delivery-app'),
    at('/Users/you/项目/个人项目/workflow-app'),
  ];

  it('空查询返回全部', () => {
    expect(matchWorkspaces(items, '   ')).toHaveLength(items.length);
  });

  it('按目录名命中，且不分大小写', () => {
    expect(matchWorkspaces(items, 'MODULES-REPO').map((item) => basenameOf(item.path))).toEqual([
      'modules-repo',
    ]);
  });

  it('按备注别名（title）命中', () => {
    expect(matchWorkspaces(items, '模块').map((item) => basenameOf(item.path))).toEqual([
      'modules-repo',
    ]);
  });

  it('按路径片段命中，结果顺序与原列表一致', () => {
    const result = matchWorkspaces(items, '个人项目/');
    expect(result.length).toBe(items.length);
    expect(result).toEqual(items);
  });

  it('没命中就是空数组', () => {
    expect(matchWorkspaces(items, 'zzz')).toEqual([]);
  });

  it('不返回新对象（保 identity，列表行才不白重画）', () => {
    expect(matchWorkspaces(items, '工作台')[0]).toBe(items[0]);
  });

  it('搜索覆盖 environment 的全部文件夹路径与名称', () => {
    const environments = [
      env('env-demo', ['/w/main', '/w/packages/extra']),
      env('env-other', ['/w/other']),
    ];
    const multi = [
      ws('w-demo', '/w/main', '演示', 'env-demo'),
      ws('w-other', '/w/other', '别的', 'env-other'),
    ];

    expect(matchWorkspaces(multi, 'packages/extra', environments).map((item) => item.workspaceId)).toEqual([
      'w-demo',
    ]);
    expect(matchWorkspaces(multi, 'extra', environments).map((item) => item.workspaceId)).toEqual(['w-demo']);
    expect(matchWorkspaces(multi, 'w/main', environments).map((item) => item.workspaceId)).toEqual(['w-demo']);
  });

  it('空查询返回全部原条目（对象 identity 不变）', () => {
    const result = matchWorkspaces(items, '   ', []);
    expect(result).toEqual(items);
    expect(result[0]).toBe(items[0]);
  });

  it('默认工作区的本地名称也能被搜索命中', () => {
    const items = [at('/a/default-workspace', 'default-workspace')];
    expect(matchWorkspaces(items, '默认工作区', undefined, '默认工作区')).toEqual(items);
  });
});

describe('workspaceTooltipOf（主文件夹 + 全部文件夹 + 工坊配置提示）', () => {
  const t = (key: string, params: Record<string, unknown> = {}): string =>
    `${key}:${String(params['path'] ?? '')}`;

  it('单目录只列主文件夹', () => {
    const item = ws('w1', '/w/main', '演示');
    expect(workspaceTooltipOf(item, [], t)).toBe('project.folders.main:/w/main');
    expect(workspaceTooltipOf(item, undefined, t)).toBe('project.folders.main:/w/main');
  });

  it('多目录列出主文件夹与全部附带文件夹', () => {
    const item = ws('w1', '/w/main', '演示', 'env-1');
    const environments = [env('env-1', ['/w/main', '/w/lib', '/w/docs'])];

    expect(workspaceTooltipOf(item, environments, t)).toBe(
      'project.folders.main:/w/main\nproject.folders.other:/w/lib\nproject.folders.other:/w/docs',
    );
  });

  it('工坊目录只是次要文件夹：追加可操作的配置提示', () => {
    const item = ws('w1', '/w/main', '演示', 'env-1');
    const environments = [env('env-1', ['/w/main', '/Users/you/.dsh/workbench/diy'])];

    expect(workspaceTooltipOf(item, environments, t)).toContain('project.workshop.notMain:');
    expect(workspaceTooltipOf(item, environments, t)).toContain(
      'project.folders.other:/Users/you/.dsh/workbench/diy',
    );
  });
});
