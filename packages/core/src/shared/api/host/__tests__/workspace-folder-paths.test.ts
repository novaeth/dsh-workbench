import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type {
  DshHostContext,
  DshWorkspaceRecord,
  DshWorkspaceRegistry,
} from '@dsh-workbench/shared/host-internal/base';
import { workspaceFolderPathsOf } from '../workbench/workspace-root';

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function tempRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wb-workspace-folders-'));
  const real = realpathSync(dir);
  roots.push(real);
  return real;
}

interface FakeItem {
  readonly id: string;
  readonly folders: readonly string[];
}

function fakeRegistry(
  items: readonly FakeItem[],
  options: { readonly environmentThrows?: boolean; readonly listThrows?: boolean } = {},
): DshWorkspaceRegistry {
  const byId = new Map(items.map((item) => [`${item.id}-env`, item]));
  const environmentOf = (id: string) => {
    if (options.environmentThrows === true) throw new Error('environment store broken');
    const item = byId.get(id);
    if (item === undefined) return undefined;
    return {
      id,
      resources: item.folders.map((path) => ({ kind: 'dir', path })),
      createdAt: '',
      updatedAt: '',
    };
  };
  return {
    list: () => {
      if (options.listThrows === true) throw new Error('domain closed');
      return items.map((item) => ({
        id: item.id,
        defaultEnvironmentId: `${item.id}-env`,
        title: item.id,
      } as unknown as DshWorkspaceRecord));
    },
    environments: {
      mainDirectory: (id: string) => {
        const item = byId.get(id);
        if (item === undefined) throw new Error(`unknown environment ${id}`);
        return item.folders[0] ?? '';
      },
      get: environmentOf,
      require: (id: string) => {
        const environment = environmentOf(id);
        if (environment === undefined) throw new Error(`unknown environment ${id}`);
        return environment;
      },
    },
  } as unknown as DshWorkspaceRegistry;
}

function ctxFor(registry: DshWorkspaceRegistry | undefined): DshHostContext {
  return {
    get: (name: string) => (name === 'workspaceRegistry' ? registry : undefined),
    logger: { warn: () => undefined },
  } as unknown as DshHostContext;
}

describe('workspaceFolderPathsOf', () => {
  it('下发宿主 realpath 规范化后的文件夹列表，并保留顺序', () => {
    const root = tempRoot();
    const realMain = join(root, 'real-main');
    mkdirSync(realMain);
    const linkMain = join(root, 'link-main');
    symlinkSync(realMain, linkMain);
    const extra = join(root, 'extra');
    mkdirSync(extra);
    const registry = fakeRegistry([{ id: 'w1', folders: [linkMain, extra] }]);

    expect(workspaceFolderPathsOf(ctxFor(registry))).toEqual({
      ok: true,
      environments: [{ environmentId: 'w1-env', folders: [realpathSync(realMain), realpathSync(extra)] }],
    });
  });

  it('environment 读取失败时回落主文件夹，并下发规范化后的主文件夹', () => {
    const root = tempRoot();
    const realMain = join(root, 'real-main');
    mkdirSync(realMain);
    const linkMain = join(root, 'link-main');
    symlinkSync(realMain, linkMain);
    const registry = fakeRegistry(
      [{ id: 'w1', folders: [linkMain, join(root, 'extra')] }],
      { environmentThrows: true },
    );

    expect(workspaceFolderPathsOf(ctxFor(registry))).toEqual({
      ok: true,
      environments: [{ environmentId: 'w1-env', folders: [realpathSync(realMain)] }],
    });
  });

  it('多个工作区各带自己的 environment 条目，顺序按登记表', () => {
    const root = tempRoot();
    const first = join(root, 'first');
    const second = join(root, 'second');
    mkdirSync(first);
    mkdirSync(second);
    const registry = fakeRegistry([
      { id: 'w1', folders: [first] },
      { id: 'w2', folders: [second] },
    ]);

    expect(workspaceFolderPathsOf(ctxFor(registry)).environments.map((entry) => entry.environmentId)).toEqual([
      'w1-env',
      'w2-env',
    ]);
  });

  it('没有登记表服务或登记表读不出来时给空载荷，不发假路径', () => {
    expect(workspaceFolderPathsOf(ctxFor(undefined))).toEqual({ ok: true, environments: [] });
    expect(workspaceFolderPathsOf(ctxFor(fakeRegistry([], { listThrows: true })))).toEqual({
      ok: true,
      environments: [],
    });
  });
});
