import { mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type {
  DshHostContext,
  DshWorkspaceRecord,
  DshWorkspaceRegistry,
} from '@dsh-workbench/shared/host-internal/base';
import { registeredWorkspacePathOf, sessionWorkspaceOf } from '../workbench/workspace-root';

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function tempRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wb-session-workspace-'));
  const real = realpathSync(dir);
  roots.push(real);
  return real;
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

interface MultiWorkspace {
  readonly record: DshWorkspaceRecord;
  readonly main: string;
  readonly folders: readonly string[];
}

function multiWorkspace(
  id: string,
  title: string,
  folders: readonly string[],
  sessionIds: readonly string[] = [],
): MultiWorkspace {
  return {
    record: {
      id,
      defaultEnvironmentId: `${id}-env`,
      title,
      sessionIds,
    } as unknown as DshWorkspaceRecord,
    main: folders[0] ?? '',
    folders,
  };
}

function multiRegistry(
  items: readonly MultiWorkspace[],
  options: {
    readonly listThrows?: boolean;
    readonly environmentThrows?: boolean;
    readonly sessionThrows?: boolean;
  } = {},
): DshWorkspaceRegistry {
  const environments = new Map(items.map((item) => [String(item.record.defaultEnvironmentId), item.folders]));
  const environmentOf = (id: string) => {
    if (options.environmentThrows === true) throw new Error('environment store broken');
    const folders = environments.get(id);
    if (folders === undefined) return undefined;
    return {
      id,
      resources: folders.map((path) => ({ kind: 'dir', path })),
      createdAt: '',
      updatedAt: '',
    };
  };
  return {
    list: () => {
      if (options.listThrows === true) throw new Error('domain closed');
      return items.map((item) => item.record);
    },
    create: async () => undefined,
    resolveByPath: async (dir: string) => {
      const hit = items.find((item) => item.main === dir);
      if (hit === undefined) throw new Error(`ENOENT: ${dir}`);
      return hit.record;
    },
    resolveBySession: (sessionId: string) => {
      if (options.sessionThrows === true) throw new Error('session lookup broken');
      return items.find((item) =>
        ((item.record.sessionIds ?? []) as readonly string[]).includes(sessionId),
      )?.record;
    },
    environments: {
      mainDirectory: (id: string) => {
        const folders = environments.get(id);
        if (folders === undefined) throw new Error(`unknown environment ${id}`);
        return folders[0] ?? '';
      },
      get: (id: string) => environmentOf(id),
      require: (id: string) => {
        const environment = environmentOf(id);
        if (environment === undefined) throw new Error(`unknown environment ${id}`);
        return environment;
      },
    },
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

describe('sessionWorkspaceOf（多目录与会话归属）', () => {
  it('有会话 id：按会话归属解析，cwd 在次要文件夹子目录里取该文件夹根', async () => {
    const root = tempRoot();
    const item = multiWorkspace('w1', '多目录', [root, join(root, 'lib')], ['s1']);
    const registry = multiRegistry([item]);

    expect(await sessionWorkspaceOf(ctxFor(registry), join(root, 'lib', 'src'), 's1')).toEqual({
      root: join(root, 'lib'),
      title: '多目录',
    });
  });

  it('有会话 id 且 cwd 不属于任何文件夹：仍归该工作区，根回退 cwd', async () => {
    const root = tempRoot();
    const legacy = join(root, 'legacy');
    const item = multiWorkspace('w1', '多目录', [join(root, 'main'), join(root, 'extra')], ['s1']);
    const registry = multiRegistry([item]);

    expect(await sessionWorkspaceOf(ctxFor(registry), legacy, 's1')).toEqual({
      root: legacy,
      title: '多目录',
    });
  });

  it('有会话 id 且 cwd 为空：回退主文件夹', async () => {
    const main = join(tempRoot(), 'main');
    const item = multiWorkspace('w1', '多目录', [main, join(main, '..', 'extra')], ['s1']);
    const registry = multiRegistry([item]);

    expect(await sessionWorkspaceOf(ctxFor(registry), '', 's1')).toEqual({ root: main, title: '多目录' });
  });

  it('无会话 id：cwd 在任意工作区的次要文件夹里也解析到该文件夹根', async () => {
    const root = tempRoot();
    const extra = join(root, 'extra');
    const item = multiWorkspace('w1', '多目录', [join(root, 'main'), extra]);
    const registry = multiRegistry([item]);

    expect(await sessionWorkspaceOf(ctxFor(registry), join(extra, 'src'))).toEqual({
      root: extra,
      title: '多目录',
    });
  });

  it('无会话 id：主文件夹优先于更深层的次要文件夹', async () => {
    const root = tempRoot();
    const main = join(root, 'a');
    const inner = join(main, 'inner');
    const registry = multiRegistry([
      multiWorkspace('w1', '主文件夹', [main]),
      multiWorkspace('w2', '次文件夹', [join(root, 'other'), inner]),
    ]);

    expect(await sessionWorkspaceOf(ctxFor(registry), join(inner, 'deep'))).toEqual({
      root: main,
      title: '主文件夹',
    });
  });

  it('共享文件夹按登记顺序归属；有会话 id 时会话归属优先', async () => {
    const root = tempRoot();
    const shared = join(root, 'shared');
    const first = multiWorkspace('w1', '先登记', [join(root, 'a'), shared], ['s1']);
    const second = multiWorkspace('w2', '后登记', [join(root, 'b'), shared], ['s2']);
    const registry = multiRegistry([first, second]);
    const cwd = join(shared, 'pkg');

    expect(await sessionWorkspaceOf(ctxFor(registry), cwd)).toEqual({ root: shared, title: '先登记' });
    expect(await sessionWorkspaceOf(ctxFor(registry), cwd, 's2')).toEqual({ root: shared, title: '后登记' });
  });

  it('环境读取失败时回退主文件夹路径扫描', async () => {
    const root = tempRoot();
    const item = multiWorkspace('w1', '主文件夹', [root, join(root, 'extra')]);
    const registry = multiRegistry([item], { environmentThrows: true });

    expect(await sessionWorkspaceOf(ctxFor(registry), join(root, 'sub'))).toEqual({ root, title: '主文件夹' });
  });
});

describe('registeredWorkspacePathOf（多目录与会话归属）', () => {
  it('有会话 id：按会话归属解析，cwd 在次要文件夹子目录里取该文件夹根', () => {
    const root = tempRoot();
    const extra = join(root, 'extra');
    const registry = multiRegistry([
      multiWorkspace('w1', '多目录', [join(root, 'main'), extra], ['s1']),
      multiWorkspace('w2', '别的', [join(root, 'other')], ['s2']),
    ]);

    expect(registeredWorkspacePathOf(ctxFor(registry), join(extra, 'src'), 's1')).toBe(extra);
  });

  it('有会话 id 且 cwd 不属于任何文件夹：回退 cwd', () => {
    const root = tempRoot();
    const legacy = join(root, 'legacy');
    const registry = multiRegistry([multiWorkspace('w1', '多目录', [join(root, 'main')], ['s1'])]);

    expect(registeredWorkspacePathOf(ctxFor(registry), legacy, 's1')).toBe(legacy);
  });

  it('无会话 id：次要文件夹或其子目录也命中；没有命中仍为 null', () => {
    const root = tempRoot();
    const extra = join(root, 'extra');
    const registry = multiRegistry([multiWorkspace('w1', '多目录', [join(root, 'main'), extra])]);

    expect(registeredWorkspacePathOf(ctxFor(registry), join(extra, 'src'))).toBe(extra);
    expect(registeredWorkspacePathOf(ctxFor(registry), join(root, 'nowhere'))).toBeNull();
  });

  it('主文件夹优先于更深层的次要文件夹', () => {
    const root = tempRoot();
    const main = join(root, 'a');
    const inner = join(main, 'inner');
    const registry = multiRegistry([
      multiWorkspace('w1', '主文件夹', [main]),
      multiWorkspace('w2', '次文件夹', [join(root, 'other'), inner]),
    ]);

    expect(registeredWorkspacePathOf(ctxFor(registry), join(inner, 'deep'))).toBe(main);
  });

  it('会话反查抛错时退回路径扫描', () => {
    const root = tempRoot();
    const registry = multiRegistry([multiWorkspace('w1', '多目录', [root], ['s1'])], {
      sessionThrows: true,
    });

    expect(registeredWorkspacePathOf(ctxFor(registry), join(root, 'sub'), 's1')).toBe(root);
  });

  it('★ 一个工作区的主目录读不出来：跳过它，另一个工作区的次要文件夹仍命中', () => {
    const root = tempRoot();
    const extra = join(root, 'extra');
    const broken = multiWorkspace('w-broken', '坏', [join(root, 'broken')]);
    const healthy = multiWorkspace('w-ok', '好', [join(root, 'main'), extra]);
    const base = multiRegistry([broken, healthy]);
    const original = base.environments;
    const registry = {
      ...base,
      environments: {
        ...original,
        mainDirectory: (id: string) => {
          if (id === String(broken.record.defaultEnvironmentId)) throw new Error('main broken');
          return (original.mainDirectory as unknown as (environmentId: string) => string)(id);
        },
      },
    } as unknown as DshWorkspaceRegistry;

    expect(registeredWorkspacePathOf(ctxFor(registry), join(extra, 'src'))).toBe(extra);
  });

  it('登记表读不出来时即使有会话 id 也不假装知道', () => {
    const registry = multiRegistry([], { listThrows: true, sessionThrows: true });

    expect(registeredWorkspacePathOf(ctxFor(registry), '/w/a', 's1')).toBeNull();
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

describe('同步与异步走同一套工作区根规则', () => {
  it('★ 符号链接下的目录：两条入口给出同一个登记根', async () => {
    const root = tempRoot();
    const link = join(root, 'link');
    symlinkSync(root, link);
    const item = multiWorkspace('w1', '符号链接', [root, join(root, 'extra')]);
    const registry = multiRegistry([item]);
    const cwd = join(link, 'pkg');

    expect(await sessionWorkspaceOf(ctxFor(registry), cwd)).toEqual({ root, title: '符号链接' });
    expect(registeredWorkspacePathOf(ctxFor(registry), cwd)).toBe(root);
  });
});
