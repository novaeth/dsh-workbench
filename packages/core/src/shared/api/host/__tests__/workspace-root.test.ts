import { mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { DshHostContext, DshWorkspaceRecord, DshWorkspaceRegistry } from '@dsh-workbench/shared/host';
import { registeredWorkspacePathOf, sessionWorkspaceOf } from '../workbench/workspace-root';

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function tempRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wb-session-workspace-'));
  roots.push(dir);
  return dir;
}

interface FakeWorkspace {
  readonly record: DshWorkspaceRecord;
  readonly path: string;
}

function fakeWorkspace(path: string, title = '演示工作区', id = 'w1'): FakeWorkspace {
  return {
    path,
    record: { id, defaultEnvironmentId: `${id}-env`, title } as unknown as DshWorkspaceRecord,
  };
}

function environmentsOf(items: readonly FakeWorkspace[]): DshWorkspaceRegistry['environments'] {
  const paths = new Map<string, string>(items.map((item) => [String(item.record.defaultEnvironmentId), item.path]));
  return {
    mainDirectory: (id: string) => {
      const path = paths.get(id);
      if (path === undefined) throw new Error(`unknown environment ${id}`);
      return path;
    },
  } as unknown as DshWorkspaceRegistry['environments'];
}

function ctxFor(registry: DshWorkspaceRegistry | undefined): DshHostContext {
  return { get: (name: string) => (name === 'workspaceRegistry' ? registry : undefined) } as unknown as DshHostContext;
}

function looseRegistry(...items: FakeWorkspace[]): DshWorkspaceRegistry {
  return {
    get: () => undefined,
    create: async () => undefined,
    resolveByPath: async (dir: string) => items.find((item) => item.path === dir)?.record,
    environments: environmentsOf(items),
  } as unknown as DshWorkspaceRegistry;
}

function listRegistry(...items: FakeWorkspace[]): DshWorkspaceRegistry {
  return {
    list: () => items.map((item) => item.record),
    create: async () => undefined,
    resolveByPath: async () => undefined,
    environments: environmentsOf(items),
  } as unknown as DshWorkspaceRegistry;
}

function strictRegistry(seen: string[], item: FakeWorkspace): DshWorkspaceRegistry {
  return {
    get: () => undefined,
    create: async () => undefined,
    resolveByPath: async (dir: string) => {
      seen.push(dir);
      if (dir === item.path) return item.record;
      throw new Error(`ENOENT: ${dir}`);
    },
    environments: environmentsOf([item]),
  } as unknown as DshWorkspaceRegistry;
}

describe('sessionWorkspaceOf（会话的登记工作区）', () => {
  it('cwd 就是登记工作区的根：直接命中', async () => {
    const root = tempRoot();
    const workspace = fakeWorkspace(root);

    expect(await sessionWorkspaceOf(ctxFor(looseRegistry(workspace)), root)).toEqual({
      root,
      title: '演示工作区',
    });
  });

  it('★ cwd 在它的子目录里：逐级向上，命中登记的根（板与模块都按工作区根算）', async () => {
    const root = tempRoot();
    const workspace = fakeWorkspace(root);

    expect(await sessionWorkspaceOf(ctxFor(looseRegistry(workspace)), join(root, 'modules-repo', 'packages', 'x'))).toEqual({
      root,
      title: '演示工作区',
    });
  });

  it('★★ 登记表里没有 ⇒ null —— 不扫"像工作区的目录"，不替用户挑一个', async () => {
    const root = tempRoot();

    expect(await sessionWorkspaceOf(ctxFor(looseRegistry()), join(root, 'nowhere', 'deeper'))).toBeNull();
  });

  it('没有 workspaceRegistry 服务 ⇒ null（不知道就是不知道）', async () => {
    expect(await sessionWorkspaceOf(ctxFor(undefined), '/w/a')).toBeNull();
  });

  it('没 cwd / 空串 ⇒ null', async () => {
    expect(await sessionWorkspaceOf(ctxFor(looseRegistry()), null)).toBeNull();
    expect(await sessionWorkspaceOf(ctxFor(looseRegistry()), '')).toBeNull();
    expect(await sessionWorkspaceOf(ctxFor(looseRegistry()), '   ')).toBeNull();
  });

  it('★ resolveByPath 抛（路径不存在 / realpath 失败）就跳过这一级，继续向上', async () => {
    const root = tempRoot();
    const workspace = fakeWorkspace(root, '登记名');
    const seen: string[] = [];
    const deep = join(root, 'a', 'b', 'c');

    expect(await sessionWorkspaceOf(ctxFor(strictRegistry(seen, workspace)), deep)).toEqual({
      root,
      title: '登记名',
    });
    expect(seen).toEqual([deep, join(root, 'a', 'b'), join(root, 'a'), root]);
  });

  it('★ 走到文件系统根就停下（不无限循环），没命中回 null', async () => {
    const root = tempRoot();
    const workspace = fakeWorkspace(join(root, 'elsewhere'), '别处');
    const seen: string[] = [];
    const deep = join(root, 'x', 'y', 'z');

    expect(await sessionWorkspaceOf(ctxFor(strictRegistry(seen, workspace)), deep)).toBeNull();
    expect(seen.length).toBeLessThan(64);
  });
});

describe('registeredWorkspacePathOf（同步版：审批与预览要的那一格）', () => {
  it('cwd 在登记工作区的子目录里：向上命中登记的根', () => {
    const root = tempRoot();
    const workspace = fakeWorkspace(root);

    expect(registeredWorkspacePathOf(ctxFor(listRegistry(workspace)), join(root, 'packages', 'a'))).toBe(root);
    expect(registeredWorkspacePathOf(ctxFor(listRegistry(workspace)), root)).toBe(root);
  });

  it('★★ 登记表里没有 ⇒ null —— 不扫"像工作区的目录"，也不拿工坊顶替', () => {
    const root = tempRoot();
    const other = fakeWorkspace(join(root, 'elsewhere'), '别处', 'w2');

    expect(registeredWorkspacePathOf(ctxFor(listRegistry(other)), join(root, 'nowhere', 'deeper'))).toBeNull();
  });

  it('没有 workspaceRegistry 服务 / 空 cwd ⇒ null', () => {
    expect(registeredWorkspacePathOf(ctxFor(undefined), '/w/a')).toBeNull();
    expect(registeredWorkspacePathOf(ctxFor(listRegistry()), null)).toBeNull();
    expect(registeredWorkspacePathOf(ctxFor(listRegistry()), '   ')).toBeNull();
  });

  it('★ 登记表读不出来 ⇒ null（审批屏不能因为这一格炸掉）', () => {
    const broken = {
      list: () => {
        throw new Error('domain closed');
      },
    } as unknown as DshWorkspaceRegistry;

    expect(registeredWorkspacePathOf(ctxFor(broken), '/w/a')).toBeNull();
  });

  it('★ 登记的是 realpath、cwd 走符号链接：照样认得出登记的根', () => {
    const root = tempRoot();
    const link = join(root, 'link');
    symlinkSync(root, link);
    const real = realpathSync(root);
    const workspace = fakeWorkspace(real);

    expect(registeredWorkspacePathOf(ctxFor(listRegistry(workspace)), join(link, 'packages', 'a'))).toBe(real);
  });

  it('★ 目录带尾斜杠也认得出登记的那个根', () => {
    const root = tempRoot();
    const workspace = fakeWorkspace(root);

    expect(registeredWorkspacePathOf(ctxFor(listRegistry(workspace)), `${root}/`)).toBe(root);
  });
});
