import { describe, expect, it } from 'vitest';
import {
  displayNameOf,
  isDefaultWorkspace,
  workspaceDirOf,
  workspaceLabelOf,
  workspaceLabelTextOf,
} from '../workspace-name.js';

const at = (path: string, title?: string) => ({ path, title: title ?? workspaceDirOf({ path }) });

describe('workspaceDirOf', () => {
  it('取最后一段；根路径退回自己', () => {
    expect(workspaceDirOf({ path: '/Users/you/项目/dsh-workbench' })).toBe('dsh-workbench');
    expect(workspaceDirOf({ path: '/a/b/c/' })).toBe('c');
    expect(workspaceDirOf({ path: 'relative/dir/' })).toBe('dir');
    expect(workspaceDirOf({ path: '/' })).toBe('/');
    expect(workspaceDirOf({ path: '' })).toBe('');
    expect(workspaceDirOf({ path: 'solo' })).toBe('solo');
  });

  it('认 windows 分隔符', () => {
    expect(workspaceDirOf({ path: 'C:\\work\\repo' })).toBe('repo');
    expect(workspaceDirOf({ path: 'C:\\work\\repo\\' })).toBe('repo');
  });
});

describe('isDefaultWorkspace（标题或目录名命中默认哨兵）', () => {
  it('哨兵标题（含空白包裹）与默认目录都算', () => {
    expect(isDefaultWorkspace({ path: '/a/x', title: 'default-workspace' })).toBe(true);
    expect(isDefaultWorkspace({ path: '/a/x', title: ' default-workspace ' })).toBe(true);
    expect(isDefaultWorkspace({ path: '/a/default-workspace', title: '别处的项目' })).toBe(true);
    expect(isDefaultWorkspace({ path: '/a/default-workspace', title: '' })).toBe(true);
  });

  it('普通工作区不算；名字里含哨兵也不算', () => {
    expect(isDefaultWorkspace({ path: '/a/x', title: '我的项目' })).toBe(false);
    expect(isDefaultWorkspace({ path: '/a/my-default-workspace', title: '' })).toBe(false);
    expect(isDefaultWorkspace({ path: '/a/x', title: 'default' })).toBe(false);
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

describe('workspaceLabelOf（单行显示名）', () => {
  it('自定义别名优先', () => {
    expect(workspaceLabelOf(at('/a/dsh-workbench', '工作台外壳'))).toBe('工作台外壳');
  });

  it('默认工作区给本地名；没给本地名时保留哨兵或目录名', () => {
    expect(workspaceLabelOf({ path: '/a/default-workspace', title: 'default-workspace' }, '默认工作区')).toBe(
      '默认工作区',
    );
    expect(workspaceLabelOf({ path: '/a/default-workspace', title: '' }, '默认工作区')).toBe('默认工作区');
    expect(workspaceLabelOf({ path: '/a/default-workspace', title: 'default-workspace' })).toBe('default-workspace');
  });

  it('标题为空时用目录名，不显示整条路径', () => {
    expect(workspaceLabelOf({ path: '/w/alpha', title: '' })).toBe('alpha');
    expect(workspaceLabelOf({ path: '/w/alpha', title: '   ' })).toBe('alpha');
  });

  it('路径未知但有标题时仍给出标题；都没有给空串', () => {
    expect(workspaceLabelOf({ path: '', title: '新名字' })).toBe('新名字');
    expect(workspaceLabelOf({ path: '', title: 'default-workspace' })).toBe('default-workspace');
    expect(workspaceLabelOf({ path: '', title: '' })).toBe('');
  });
});

describe('workspaceLabelTextOf（默认工作区哨兵翻译）', () => {
  it('哨兵换成给定名字；其余原样保留', () => {
    expect(workspaceLabelTextOf('default-workspace', '默认工作区')).toBe('默认工作区');
    expect(workspaceLabelTextOf('alpha', '默认工作区')).toBe('alpha');
    expect(workspaceLabelTextOf('default-workspace')).toBe('default-workspace');
  });
});
