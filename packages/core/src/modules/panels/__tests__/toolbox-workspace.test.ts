import { describe, expect, it } from 'vitest';
import type {
  DshHostContext,
  DshToolDefinition,
  DshToolRunContext,
} from '@dsh-workbench/shared/host-internal/base';
import { registerPanelsToolFamilies, type PanelsToolSurfaceDeps } from '../model/tools/tool-surface';
import { TOOLBOX_LIST_TOOL, TOOLBOX_OPEN_TOOL } from '../unit';

function setup() {
  const seenCatalog: Array<string | null | undefined> = [];
  const seenResolve: Array<string | null | undefined> = [];
  const registered: DshToolDefinition[] = [];
  const record = { id: 'w1', defaultEnvironmentId: 'env-1', title: '项目', sessionIds: ['s1'] };
  const environment = {
    id: 'env-1',
    resources: [{ kind: 'dir', path: '/w/proj' }],
    createdAt: '',
    updatedAt: '',
  };
  const workspaceRegistry = {
    list: () => [record],
    resolveBySession: (id: string) => (id === 's1' ? record : undefined),
    resolveByPath: async () => {
      throw new Error('not main');
    },
    environments: {
      mainDirectory: () => '/w/proj',
      get: () => environment,
      require: () => environment,
    },
  };
  const ctx = {
    get: (name: string) =>
      name === 'tools'
        ? {
            register: (definition: DshToolDefinition) => {
              registered.push(definition);
              return () => {};
            },
          }
        : name === 'workspaceRegistry'
          ? workspaceRegistry
          : undefined,
    logger: { info: () => {}, warn: () => {} },
  } as unknown as DshHostContext;
  const toolbox = {
    catalog: (workspace?: string | null) => {
      seenCatalog.push(workspace);
      return [];
    },
    packsOf: () => new Set(),
    resolve: (_targets: readonly string[], workspace?: string | null) => {
      seenResolve.push(workspace);
      return { packs: ['unit:demo'], unknown: [], hidden: [] };
    },
    open: () => [],
    close: () => [],
    autoOpen: () => [],
    clearAuto: () => [],
    subscribe: () => () => {},
    closedPackOf: () => undefined,
    deniedTools: () => [],
  };
  registerPanelsToolFamilies(ctx, { toolbox } as unknown as PanelsToolSurfaceDeps, ['toolbox']);
  const exec = {
    agent: { session: { id: 's1', header: { cwd: '/w/proj/sub' } } },
  } as unknown as DshToolRunContext;
  const run = async (name: string, args: unknown): Promise<Record<string, unknown>> => {
    const tool = registered.find((one) => one.name === name);
    expect(tool, name).toBeDefined();
    return (await tool?.execute?.(args, exec)) as Record<string, unknown>;
  };
  return { run, seenCatalog, seenResolve };
}

describe('工具箱工具按有效根取面板与解析模块包', () => {
  it('★ 会话 cwd 在登记工作区文件夹内：目录用有效根，不拿原始 cwd', async () => {
    const { run, seenCatalog, seenResolve } = setup();

    await run(TOOLBOX_LIST_TOOL, {});
    await run(TOOLBOX_OPEN_TOOL, { targets: ['unit:demo'] });

    expect(seenCatalog).toEqual(['/w/proj']);
    expect(seenResolve).toEqual(['/w/proj']);
  });
});
