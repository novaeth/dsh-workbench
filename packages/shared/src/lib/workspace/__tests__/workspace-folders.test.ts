import { describe, expect, it } from 'vitest';
import {
  folderContainingPath,
  workspaceDirectoryRootOf,
  workspaceFoldersOf,
  workspaceRootOf,
  type SessionDirectory,
  type WorkspaceEnvironmentFolders,
} from '../workspace-folders.js';

const env = (environmentId: string, paths: readonly string[]): WorkspaceEnvironmentFolders => ({
  environmentId,
  resources: paths.map((path) => ({ kind: 'dir', path })),
});

const workspace = (path: string, sessionIds: readonly string[] = ['s1'], environmentId = 'env-1') => ({
  defaultEnvironmentId: environmentId,
  path,
  sessionIds,
});

describe('workspaceFoldersOf', () => {
  it('按环境的目录资源顺序返回文件夹', () => {
    expect(workspaceFoldersOf(workspace('/a/main'), [env('env-1', ['/a/main', '/a/lib', '/a/docs'])])).toEqual([
      '/a/main',
      '/a/lib',
      '/a/docs',
    ]);
  });

  it('没有对应环境时回退主文件夹', () => {
    expect(workspaceFoldersOf(workspace('/a/main'), [env('env-2', ['/b/main'])])).toEqual(['/a/main']);
    expect(workspaceFoldersOf(workspace('/a/main'), [])).toEqual(['/a/main']);
    expect(workspaceFoldersOf(workspace('/a/main'), null)).toEqual(['/a/main']);
  });

  it('环境里没有目录资源时回退主文件夹', () => {
    expect(workspaceFoldersOf(workspace('/a/main'), [env('env-1', [])])).toEqual(['/a/main']);
  });

  it('忽略空路径与目录之外的资源', () => {
    const environments = [
      {
        environmentId: 'env-1',
        resources: [
          { kind: 'dir', path: '/a/main' },
          { kind: 'other', path: '/a/not-a-dir' },
          { kind: 'dir', path: '   ' },
          { kind: 'dir', path: '/a/lib' },
        ],
      },
    ];

    expect(workspaceFoldersOf(workspace('/a/main'), environments)).toEqual(['/a/main', '/a/lib']);
  });
});

describe('folderContainingPath', () => {
  const folders = ['/work/app', '/work/app/packages/web', '/work/shared'];

  it('cwd 就是文件夹时命中该文件夹', () => {
    expect(folderContainingPath(folders, '/work/shared')).toBe('/work/shared');
  });

  it('cwd 在子目录里时命中对应文件夹', () => {
    expect(folderContainingPath(folders, '/work/shared/src/view.ts')).toBe('/work/shared');
  });

  it('父文件夹与子文件夹同时登记时取更深的那个', () => {
    expect(folderContainingPath(folders, '/work/app/packages/web/src/index.ts')).toBe(
      '/work/app/packages/web',
    );
    expect(folderContainingPath(['/work/app', '/work/app/packages/web'], '/work/app/other')).toBe('/work/app');
  });

  it('前缀相同但不同目录不算命中', () => {
    expect(folderContainingPath(['/work/app'], '/work/application')).toBeNull();
  });

  it('容忍结尾斜杠与反斜杠分隔符', () => {
    expect(folderContainingPath(['/work/app/'], '/work/app/src')).toBe('/work/app/');
    expect(folderContainingPath(['C:\\work\\app'], 'C:\\work\\app\\src')).toBe('C:\\work\\app');
    expect(folderContainingPath(['C:\\'], 'C:\\work')).toBe('C:\\');
  });

  it('根目录与空输入', () => {
    expect(folderContainingPath(['/'], '/work/app')).toBe('/');
    expect(folderContainingPath([], '/work/app')).toBeNull();
    expect(folderContainingPath(['/work/app'], '   ')).toBeNull();
  });
});

describe('workspaceDirectoryRootOf', () => {
  const folders = ['/work/main', '/work/app/packages/web', '/work/shared'];

  it('目录落在文件夹里时取该文件夹；落在子目录里也取文件夹根', () => {
    expect(workspaceDirectoryRootOf(folders, '/work/shared')).toBe('/work/shared');
    expect(workspaceDirectoryRootOf(folders, '/work/shared/src/view.ts')).toBe('/work/shared');
  });

  it('交叉文件夹取更深的那个', () => {
    expect(workspaceDirectoryRootOf(folders, '/work/app/packages/web/src/index.ts')).toBe(
      '/work/app/packages/web',
    );
  });

  it('目录为空或空白时取第一个文件夹（主文件夹）', () => {
    expect(workspaceDirectoryRootOf(folders, '')).toBe('/work/main');
    expect(workspaceDirectoryRootOf(folders, '   ')).toBe('/work/main');
  });

  it('目录不在任何文件夹里时取 trim 后的原目录', () => {
    expect(workspaceDirectoryRootOf(folders, '  /work/legacy  ')).toBe('/work/legacy');
    expect(workspaceDirectoryRootOf(folders, '/work/application')).toBe('/work/application');
  });

  it('没有文件夹时：空目录为空串，非空目录仍取原目录', () => {
    expect(workspaceDirectoryRootOf([], '')).toBe('');
    expect(workspaceDirectoryRootOf([], '  /work/legacy  ')).toBe('/work/legacy');
  });

  it('尾斜杠与 Windows 分隔符、盘符大小写按同一规则归属', () => {
    expect(workspaceDirectoryRootOf(['/work/shared/'], '/work/shared/src')).toBe('/work/shared/');
    expect(workspaceDirectoryRootOf(['C:\\work\\app'], 'c:\\work\\app\\src')).toBe('C:\\work\\app');
  });
});

describe('workspaceRootOf', () => {
  const environments = [env('env-1', ['/work/main', '/work/app/packages/web', '/work/shared'])];
  const session = (id: string, cwd?: string): SessionDirectory => (cwd === undefined ? { id } : { id, cwd });

  it('当前会话在次要文件夹里工作时用该文件夹', () => {
    const root = workspaceRootOf({
      workspace: workspace('/work/main'),
      session: session('s1', '/work/app/packages/web'),
      environments,
    });

    expect(root).toBe('/work/app/packages/web');
  });

  it('当前会话在次要文件夹的子目录里工作时取该文件夹根', () => {
    const root = workspaceRootOf({
      workspace: workspace('/work/main'),
      session: session('s1', '/work/shared/src'),
      environments,
    });

    expect(root).toBe('/work/shared');
  });

  it('当前会话在主文件夹里工作时用主文件夹', () => {
    const root = workspaceRootOf({
      workspace: workspace('/work/main'),
      session: session('s1', '/work/main'),
      environments,
    });

    expect(root).toBe('/work/main');
  });

  it('主文件夹改了，旧会话仍用它的旧工作目录（即使旧目录已被移除）', () => {
    const root = workspaceRootOf({
      workspace: workspace('/work/main'),
      session: session('s1', '/work/legacy'),
      environments: [env('env-1', ['/work/main', '/work/app/packages/web'])],
    });

    expect(root).toBe('/work/legacy');
  });

  it('新会话没有 cwd 时用主文件夹', () => {
    const root = workspaceRootOf({
      workspace: workspace('/work/main'),
      session: session('s1'),
      environments,
    });

    expect(root).toBe('/work/main');
  });

  it('cwd 空白或没有当前会话时回退主文件夹', () => {
    expect(
      workspaceRootOf({ workspace: workspace('/work/main'), session: session('s1', '   '), environments }),
    ).toBe('/work/main');
    expect(
      workspaceRootOf({ workspace: workspace('/work/main'), session: null, environments }),
    ).toBe('/work/main');
  });

  it('会话不属于该工作区时回退主文件夹', () => {
    const root = workspaceRootOf({
      workspace: workspace('/work/main', ['other']),
      session: session('s1', '/work/shared'),
      environments,
    });

    expect(root).toBe('/work/main');
  });

  it('没有环境数据时，属于该工作区的会话仍按自己的 cwd', () => {
    expect(
      workspaceRootOf({
        workspace: workspace('/work/main'),
        session: session('s1', '/work/legacy'),
        environments: null,
      }),
    ).toBe('/work/legacy');
  });
});
