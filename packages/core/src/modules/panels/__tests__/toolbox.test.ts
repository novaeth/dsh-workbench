import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createNoopUnitDataReader } from '@dsh-workbench/shared/testing';
import type { HostContext, UnitManifest } from '@dsh-workbench/shared';
import type { DshToolDefinition } from '@dsh-workbench/shared/host-internal/dsh';
import { type McpServerPacks } from '@dsh-workbench/shared/host-internal/adapters';
import { MCP_TOOLS_SERVICE, PANELS_SERVICE, SESSION_PROJECTIONS_SERVICE, TOOLBOX_SERVICE } from '@dsh-workbench/shared/host-internal/runtime';
import { UNITS_SERVICE } from '@dsh-workbench/shared/host-internal/unit';
import { WORKBENCH_ADAPTERS } from '@dsh-workbench/shared/host-internal/adapters';
import { hostSurface } from '@dsh-workbench/shared/host-internal/platform';
import { createWorkspaceStore } from '@dsh-workbench/shared/host-internal/runtime';
import { createHostKit } from '@dsh-workbench/shared/host-internal/unit';
import { panelsHost } from '../index';
import { createToolbox } from '../model/tools/toolbox';
import { flowPacksOf } from '../model/flow/step-guidance';
import type { PanelsService } from '../model/service';
import type { SkillProvider } from '../model/unit/unit-skills';
import {
  DIAGNOSE_TOOLS,
  DIY_FLOW_TOOLS,
  DIY_PACK_TOOLS,
  DIY_PLAN_TOOL,
  DIY_STEP_TOOL,
  MANAGE_TOOLS,
  MODULES_LIST_TOOL,
  PANELS_SHOW_TOOL,
  TOOLBOX_CLOSE_TOOL,
  TOOLBOX_LIST_TOOL,
  TOOLBOX_OPEN_TOOL,
  panelsUnit,
} from '../unit';
import { testAdaptersWith } from './test-adapters';

const boardUnit: UnitManifest = {
  id: 'board-x',
  title: { zh: '看板 X', en: 'Board X' },
  titleKey: 'board.x',
  card: null,
  host: { inject: [], optional: [] },
  tools: [
    { name: 'workbench_board_x_list', writes: false },
    { name: 'workbench_board_x_do', writes: true },
  ],
};

const offUnit: UnitManifest = {
  id: 'off-y',
  title: { zh: '没上板 Y', en: 'Off Y' },
  titleKey: 'off.y',
  card: null,
  host: { inject: [], optional: [] },
  tools: [{ name: 'workbench_off_y_list', writes: false }],
};

const adapters = testAdaptersWith({ root: () => dir, profile: () => profileDir });

let dir = '';
let profileDir = '';
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-panels-toolbox-'));
  profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-panels-toolbox-profile-'));
  fs.writeFileSync(
    path.join(profileDir, 'package.json'),
    JSON.stringify({ name: 'dsh-profile-test', dsh: { profile: { bundles: [] } }, dependencies: {} }),
    'utf8',
  );
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(profileDir, { recursive: true, force: true });
});

const store = () => createWorkspaceStore({ root: dir });

function mount(
  mcp: readonly McpServerPacks[] = [],
  extra: readonly UnitManifest[] = [],
  presetOf: (session: string) => string | null = () => null,
  skills = true,
  ownedExtra: readonly string[] = [],
) {
  const registered: DshToolDefinition[] = [];
  const warnings: string[] = [];
  const handlers = new Map<string, (payload: unknown) => void>();
  const events: Array<{ readonly event: string; readonly payload: unknown }> = [];
  const unitListeners = new Set<() => void>();
  const provided = new Map<string, unknown>();
  const skillRegistry = {
    providers: [] as SkillProvider[],
    invalidations: 0,
    registerProvider(create: (control: { readonly signal: AbortSignal; invalidate(): void }) => SkillProvider) {
      skillRegistry.providers.push(
        create({
          signal: new AbortController().signal,
          invalidate: () => {
            skillRegistry.invalidations += 1;
          },
        }),
      );
      return () => {};
    },
  };
  const ctx = {
    get: (key: string) =>
      key === WORKBENCH_ADAPTERS
        ? adapters
        : key === SESSION_PROJECTIONS_SERVICE
          ? {
              stateOf: (session: unknown) =>
                presetOf(
                  typeof session === 'object' && session !== null
                    ? String((session as { id?: unknown }).id ?? '')
                    : String(session),
                ),
            }
          : key === MCP_TOOLS_SERVICE
            ? { servers: () => mcp }
            : key === TOOLBOX_SERVICE
            ? provided.get(TOOLBOX_SERVICE)
            : key === 'tools'
              ? {
                  register: (definition: DshToolDefinition) => {
                    registered.push(definition);
                    return () => {};
                  },
                }
              : key === UNITS_SERVICE
              ? {
                  subscribe: (listener: () => void) => {
                    unitListeners.add(listener);
                    return () => { unitListeners.delete(listener); };
                  },
                }
              : key === 'skills'
                ? skills
                  ? skillRegistry
                  : undefined
                : key === 'workspaceRegistry'
                  ? { list: () => [{ defaultEnvironmentId: dir, title: 'workspace' }], environments: { mainDirectory: (id: string) => id } }
                  : undefined,
    on: (event: string, handler: (payload: unknown) => void) => {
      handlers.set(event, handler);
      return () => { handlers.delete(event); };
    },
    emit: (event: string, payload: unknown) => {
      events.push({ event, payload });
    },
    provide: (name: string, service: unknown) => {
      provided.set(name, service);
      return () => {};
    },
    logger: { info: () => {}, warn: (message: string) => { warnings.push(message); } },
  } as unknown as HostContext;

  const mounted = panelsHost.mount({
    manifest: panelsUnit,
    ctx,
    logger: { info: () => {}, warn: (message: string) => { warnings.push(message); } },
    manifests: () => [panelsUnit, boardUnit, ...extra],
    ownedUnits: () => [panelsUnit.id, 'board-x', ...ownedExtra],
    store: store(),
    data: createNoopUnitDataReader(),
    ...createHostKit({ libInstallCommand: (options) => `npm i ${options.need.name}`, surface: hostSurface(), workspaceRootOf: async () => null }),
  });
  mounted.registerTools();
  return {
    mounted,
    registered,
    handlers,
    warnings,
    skillRegistry,
    provided,
    events,
    unitsChanged: () => {
      for (const listener of [...unitListeners]) listener();
    },
  };
}

const exec = (session?: string) =>
  ({
    agent: {
      ...(session === undefined
        ? {}
        : { session: { id: session, header: { cwd: dir } } }),
    },
  }) as never;

function tool(registered: readonly DshToolDefinition[], name: string): DshToolDefinition {
  const found = registered.find((definition) => definition.name === name);
  if (found === undefined) throw new Error(`没有注册 ${name}`);
  return found;
}

async function call(
  registered: readonly DshToolDefinition[],
  name: string,
  args: unknown,
  session?: string,
): Promise<Record<string, unknown>> {
  return (await tool(registered, name).execute?.(args, exec(session))) as Record<string, unknown>;
}

const deniedOf = (
  mounted: ReturnType<typeof mount>['mounted'],
  session: string | null,
  preset: string | null = null,
): readonly string[] => mounted.gate?.deniedTools({ workspace: dir, preset, session }) ?? [];

const reasonOf = (
  mounted: ReturnType<typeof mount>['mounted'],
  name: string,
  session: string | null,
  preset: string | null = null,
): string | undefined => mounted.gate?.denyReason?.(name, { workspace: dir, preset, session });

describe('工具箱：默认只留控制面，按会话开包', () => {
  it('清单：三个控制工具都在，开包那把不算写', () => {
    const openTool = panelsUnit.tools?.find((one) => one.name === TOOLBOX_OPEN_TOOL);

    expect(panelsUnit.tools?.map((one) => one.name)).toEqual(
      expect.arrayContaining([TOOLBOX_LIST_TOOL, TOOLBOX_OPEN_TOOL, TOOLBOX_CLOSE_TOOL]),
    );
    expect(openTool?.writes).toBe(false);
  });

  it('★ 默认会话：manage / diagnose / 六个 DIY 子包 / 单元包全收着；开一个单元包只放它自己', async () => {
    const { mounted, registered } = mount();
    const all = new Set([
      ...MANAGE_TOOLS,
      ...DIAGNOSE_TOOLS,
      ...DIY_PACK_TOOLS,
      'workbench_board_x_list',
      'workbench_board_x_do',
    ]);

    expect(new Set(deniedOf(mounted, 's-1'))).toEqual(all);
    expect(deniedOf(mounted, 's-1')).not.toContain('workbench_board_x_always');

    await call(registered, TOOLBOX_OPEN_TOOL, { targets: ['unit:board-x'] }, 's-1');
    const afterUnit = deniedOf(mounted, 's-1');

    expect(afterUnit).not.toContain('workbench_board_x_list');
    expect(afterUnit).toContain(MANAGE_TOOLS[0]);
    expect(afterUnit).toContain(DIY_PACK_TOOLS[0]);
  });

  it('★ 批量开：一次传多个 target，全部生效', async () => {
    const { mounted, registered } = mount();

    const opened = await call(registered, TOOLBOX_OPEN_TOOL, { targets: ['manage', 'unit:board-x'] }, 's-1');

    expect(opened['newly']).toEqual(['manage', 'unit:board-x']);
    const after = deniedOf(mounted, 's-1');
    const managed = new Set<string>([...MANAGE_TOOLS]);
    for (const name of [...MANAGE_TOOLS, 'workbench_board_x_list']) expect(after).not.toContain(name);
    for (const name of DIY_PACK_TOOLS.filter((one) => !managed.has(one))) expect(after).toContain(name);
  });

  it('★ 超过 8 个 target：整次拒绝并说明上限与数量，不悄悄丢弃', async () => {
    const { mounted, registered } = mount();
    const targets = [
      'manage',
      'diagnose',
      'diy-flow',
      'diy-probe',
      'diy-build',
      'diy-page',
      'diy-debug',
      'diy-record',
      'unit:board-x',
    ];
    const result = await call(registered, TOOLBOX_OPEN_TOOL, { targets }, 's-1');
    const text = String(result['text']);

    expect(text).toContain('一次最多 8 个');
    expect(text).toContain('9 个');
    expect(text).toContain('分批');
    expect(deniedOf(mounted, 's-1')).toContain(MANAGE_TOOLS[0]);
    expect(deniedOf(mounted, 's-1')).toContain('workbench_board_x_list');
  });

  it('★ target 参数说明写明上限：一次最多 8 个', () => {
    const { registered } = mount();
    const open = registered.find((one) => one.name === TOOLBOX_OPEN_TOOL);
    const targets = (open?.parameters as { properties?: Record<string, { description?: string }> }).properties?.['targets'];

    expect(targets?.description).toContain('最多 8 个');
  });

  it('幂等：再开同一个包不重复问，返回说"本来就在开"', async () => {
    const { registered } = mount();

    await call(registered, TOOLBOX_OPEN_TOOL, { targets: ['manage'] }, 's-1');
    const again = await call(registered, TOOLBOX_OPEN_TOOL, { targets: ['manage'] }, 's-1');

    expect(again['newly']).toEqual([]);
    expect(String(again['text'])).toContain('原本已开启');
  });

  it('收包：立刻从清单里收回，不需要审批', async () => {
    const { mounted, registered } = mount();

    await call(registered, TOOLBOX_OPEN_TOOL, { targets: ['manage'] }, 's-1');
    const closed = await call(registered, TOOLBOX_CLOSE_TOOL, { targets: ['manage'] }, 's-1');

    expect(closed['closed']).toEqual(['manage']);
    expect(deniedOf(mounted, 's-1')).toContain(MANAGE_TOOLS[0]);
  });

  it('会话隔离：s-1 开了 manage，s-2 还是默认面', async () => {
    const { mounted, registered } = mount();

    await call(registered, TOOLBOX_OPEN_TOOL, { targets: ['manage'] }, 's-1');

    expect(deniedOf(mounted, 's-1')).not.toContain(MANAGE_TOOLS[0]);
    expect(deniedOf(mounted, 's-2')).toContain(MANAGE_TOOLS[0]);
  });

  it('DIY 模式只开 diy-flow；判去向之前写文件被拒；显式收掉之后不再默认开回来', async () => {
    const { mounted, registered } = mount();
    const flow = new Set<string>(DIY_FLOW_TOOLS);
    const notBorrowed = MANAGE_TOOLS.filter((one) => one !== MODULES_LIST_TOOL);
    const closedDiy = DIY_PACK_TOOLS.filter((one) => !flow.has(one));

    expect(new Set(deniedOf(mounted, 's-1', 'workbench-diy'))).toEqual(
      new Set([
        ...notBorrowed,
        ...DIAGNOSE_TOOLS,
        ...closedDiy,
        'write',
        'edit',
        'workbench_board_x_list',
        'workbench_board_x_do',
      ]),
    );
    await call(registered, TOOLBOX_CLOSE_TOOL, { targets: ['diy-flow'] }, 's-1');
    expect(new Set(deniedOf(mounted, 's-1', 'workbench-diy'))).toEqual(
      new Set([
        ...MANAGE_TOOLS,
        ...DIAGNOSE_TOOLS,
        ...DIY_PACK_TOOLS,
        'write',
        'edit',
        'workbench_board_x_list',
        'workbench_board_x_do',
      ]),
    );
  });

  it('★ 流程步变化会通知 gate；build 步写工具不再被流程闸拒', async () => {
    const { mounted, registered } = mount();
    let changes = 0;
    const off = mounted.gate?.subscribe?.(() => {
      changes += 1;
    });

    await call(registered, DIY_PLAN_TOOL, { destination: 'board', summary: '盯库存' }, 's-1');
    const probing = deniedOf(mounted, 's-1', 'workbench-diy');
    expect(probing).toContain('write');
    expect(probing).not.toContain('workbench_diy_recon');
    expect(probing).toContain('workbench_diy_install');

    await call(registered, DIY_STEP_TOOL, { sites: [] }, 's-1');
    await call(
      registered,
      DIY_PLAN_TOOL,
      {
        destination: 'board',
        summary: '盯库存',
        see: ['一眼'],
        do: ['一点'],
        agent: ['一件'],
        data: ['一处'],
        shots: [{ caption: '库存卡片', ascii: '库存 8 件' }],
      },
      's-1',
    );

    const building = deniedOf(mounted, 's-1', 'workbench-diy');
    expect(changes).toBeGreaterThanOrEqual(2);
    expect(building).not.toContain('write');
    expect(building).not.toContain('workbench_diy_install');
    expect(building).not.toContain('workbench_diy_recon');
    expect(building).toContain('workbench_diy_state');
    off?.();
  });

  it('★ 用户先收掉 diy-build：build 步不会被自动开回来，返回点名并给下一步', async () => {
    const { mounted, registered } = mount();

    await call(registered, DIY_PLAN_TOOL, { destination: 'board', summary: '盯库存' }, 's-1');
    await call(registered, TOOLBOX_CLOSE_TOOL, { targets: ['diy-build'] }, 's-1');
    await call(registered, DIY_STEP_TOOL, { sites: [] }, 's-1');
    const planned = await call(
      registered,
      DIY_PLAN_TOOL,
      {
        destination: 'board',
        summary: '盯库存',
        see: ['一眼'],
        do: ['一点'],
        agent: ['一件'],
        data: ['一处'],
        shots: [{ caption: '库存卡片', ascii: '库存 8 件' }],
      },
      's-1',
    );

    expect(String(planned['text'])).toContain('diy-build');
    expect(deniedOf(mounted, 's-1', 'workbench-diy')).toContain('workbench_diy_install');
  });

  it('★ 工坊那条会话是先建会话、再 select DIY：header 上没有 preset，list 也要说已开启', async () => {
    const { mounted, registered } = mount([], [], () => 'workbench-diy');

    const listed = await call(registered, TOOLBOX_LIST_TOOL, {}, 's-1');

    expect(String(listed['text'])).toContain('当前已开启：diy-flow');
    expect(String(listed['text'])).not.toContain('manage');
    const flow = new Set<string>(DIY_FLOW_TOOLS);
    const notBorrowed = MANAGE_TOOLS.filter((one) => one !== MODULES_LIST_TOOL);
    const closedDiy = DIY_PACK_TOOLS.filter((one) => !flow.has(one));
    expect(new Set(deniedOf(mounted, 's-1', 'workbench-diy'))).toEqual(
      new Set([
        ...notBorrowed,
        ...DIAGNOSE_TOOLS,
        ...closedDiy,
        'write',
        'edit',
        'workbench_board_x_list',
        'workbench_board_x_do',
      ]),
    );

    const again = await call(registered, TOOLBOX_OPEN_TOOL, { targets: ['manage'] }, 's-1');
    expect(String(again['text'])).toContain('DIY 模式下不提供 manage 工具包');
  });

  it('★ 自动开包：流程内单调加开，结束只收回自动开的；手动开 / 收优先', () => {
    const box = createToolbox({ manifests: () => [] });
    const preset = 'workbench-diy';

    expect([...box.packsOf('s-1', preset)]).toEqual(['diy-flow']);
    expect(box.autoOpen('s-1', flowPacksOf('probe'))).toEqual(['diy-probe']);
    expect([...box.packsOf('s-1', preset)]).toEqual(['diy-flow', 'diy-probe']);

    box.autoOpen('s-1', flowPacksOf('build'));
    expect([...box.packsOf('s-1', preset)]).toEqual(['diy-flow', 'diy-probe', 'diy-build']);
    expect(box.autoOpen('s-1', flowPacksOf('probe'))).toEqual([]);

    box.open('s-1', ['diy-record'], preset);
    box.clearAuto('s-1');
    expect([...box.packsOf('s-1', preset)]).toEqual(['diy-flow', 'diy-record']);

    box.autoOpen('s-1', flowPacksOf('build'));
    box.close('s-1', ['diy-build'], preset);
    expect(box.autoOpen('s-1', flowPacksOf('build'))).toEqual([]);
    expect(box.packsOf('s-1', preset).has('diy-build')).toBe(false);
  });

  it('★ 旧 dsh 没有会话 id：包全开，开包工具只回一句"不用开"', async () => {
    const { mounted, registered } = mount();

    expect(deniedOf(mounted, null)).toEqual([]);
    const result = await call(registered, TOOLBOX_OPEN_TOOL, { targets: ['manage'] });
    expect(String(result['text'])).toContain('全部可用');
  });

  it('未知 target：不开任何包，返回合法候选', async () => {
    const { mounted, registered } = mount();

    const result = await call(registered, TOOLBOX_OPEN_TOOL, { targets: ['unit:nope'] }, 's-1');

    expect(String(result['text'])).toContain('unit:board-x');
    expect(deniedOf(mounted, 's-1')).toContain(MANAGE_TOOLS[0]);
  });

  it('list 目录：manage + diagnose + 六个 DIY 子包 + 板子上的单元包，每个一行 id 与一句简介', async () => {
    const { registered } = mount();

    const listed = await call(registered, TOOLBOX_LIST_TOOL, {}, 's-1');
    const text = String(listed['text']);

    expect(text).toContain('manage');
    expect(text).toContain('diagnose');
    for (const id of ['diy-flow', 'diy-probe', 'diy-build', 'diy-page', 'diy-debug', 'diy-record']) {
      expect(text).toContain(id);
    }
    expect(text).toContain('unit:board-x');
    expect(text).toContain('面板 · 安装 / 卸载 / 更新模块 · 模块市场 · 长任务');
    expect(text).toContain('创建 / 安装 · 发布 / 启用 / 停用 / 长任务');
    expect(text).toContain('board_x_list · board_x_do');
  });

  it('★ 发布模块写在 diy-build 的简介里：agent 只看得到这一行，不能让它猜（2026-11-23 补上）', async () => {
    const { registered } = mount();

    const text = String((await call(registered, TOOLBOX_LIST_TOOL, {}, 's-1'))['text']);

    expect(text).toMatch(/^- diy-build — .*发布/m);
    expect(text).toMatch(/^- manage — .*安装 \/ 卸载 \/ 更新模块/m);
  });

  it('★ 单元包的简介取模块自己的 description；没写才退回工具名', () => {
    const described = createToolbox({
      manifests: () => [{ ...boardUnit, description: '看本月的任务和状态。' }],
    });
    expect(described.catalog().find((pack) => pack.id === 'unit:board-x')?.hint).toBe('看本月的任务和状态。');

    const fallback = createToolbox({ manifests: () => [boardUnit] });
    expect(fallback.catalog().find((pack) => pack.id === 'unit:board-x')?.hint).toBe('board_x_list · board_x_do');
  });
});

describe('收起的工具：拒绝理由指回包与下一步', () => {
  it('★ 默认会话：被收起的写工具点名包 + 开包工具（不再弹一张白点的审批屏）', () => {
    const { mounted } = mount();

    const reason = reasonOf(mounted, 'workbench_panels_show', 's-1');

    expect(reason).toContain('manage');
    expect(reason).toContain(TOOLBOX_OPEN_TOOL);
    expect(reason).toContain('workbench_panels_show');
  });

  it('单元包收着时点名 unit:<模块 id>', () => {
    const { mounted } = mount();

    expect(reasonOf(mounted, 'workbench_board_x_do', 's-1')).toContain('unit:board-x');
  });

  it('开包之后不再给理由', async () => {
    const { mounted, registered } = mount();

    await call(registered, TOOLBOX_OPEN_TOOL, { targets: ['manage', 'unit:board-x'] }, 's-1');

    expect(reasonOf(mounted, 'workbench_panels_show', 's-1')).toBeUndefined();
    expect(reasonOf(mounted, 'workbench_board_x_do', 's-1')).toBeUndefined();
  });

  it('★ MCP 收着时点名 mcp:<server>；开了就没了', async () => {
    const { mounted, registered } = mount([{ name: 'chrome', tools: ['mcp__chrome__list_pages'] }]);

    expect(reasonOf(mounted, 'mcp__chrome__list_pages', 's-1')).toContain('mcp:chrome');

    await call(registered, TOOLBOX_OPEN_TOOL, { targets: ['mcp:chrome'] }, 's-1');
    expect(reasonOf(mounted, 'mcp__chrome__list_pages', 's-1')).toBeUndefined();
  });

  it('没上板的单元：说的是先上板，不是先开包', () => {
    const { mounted } = mount([], [offUnit]);

    const reason = reasonOf(mounted, 'workbench_off_y_list', 's-1');

    expect(reason).toContain('off-y');
    expect(reason).toContain(PANELS_SHOW_TOOL);
  });

  it('不是工作台的名字：不接这个锅（别人的 unknown tool 照旧）', () => {
    const { mounted } = mount();

    expect(reasonOf(mounted, 'bash', 's-1')).toBeUndefined();
    expect(reasonOf(mounted, 'team_task_get', 's-1')).toBeUndefined();
  });

  it('模块的工具都在包里：没开包就是被收起；控制工具自己不算', () => {
    const { mounted } = mount();

    expect(reasonOf(mounted, 'workbench_board_x_list', 's-1')).toContain('unit:board-x');
    for (const name of [TOOLBOX_LIST_TOOL, TOOLBOX_OPEN_TOOL, TOOLBOX_CLOSE_TOOL]) {
      expect(reasonOf(mounted, name, 's-1')).toBeUndefined();
    }
  });

  it('★★ DIY 会话：借用的工具随 DIY 子包收着时，理由指向那个子包，不说 manage 不提供', () => {
    const box = createToolbox({ manifests: () => [] });
    box.close('s-1', ['diy-flow'], 'workbench-diy');

    const pack = box.closedPackOf(MODULES_LIST_TOOL, { workspace: dir, preset: 'workbench-diy', session: 's-1' });

    expect(pack?.id).toBe('diy-flow');
  });

  it('旧 dsh 没有会话 id：包全开，不给理由', () => {
    const { mounted } = mount();

    expect(reasonOf(mounted, MANAGE_TOOLS[0], null)).toBeUndefined();
  });
});

describe('MCP server 也是外部包', () => {
  const servers: readonly McpServerPacks[] = [
    { name: 'chrome', tools: ['mcp__chrome__navigate_page', 'mcp__chrome__take_snapshot'] },
  ];

  it('★ 目录里列 mcp:<server>，默认 deny 掉它的工具', async () => {
    const { mounted, registered } = mount(servers);
    const listed = await call(registered, TOOLBOX_LIST_TOOL, {}, 's-1');

    expect(String(listed['text'])).toContain('- mcp:chrome\n');
    expect(deniedOf(mounted, 's-1')).toContain('mcp__chrome__navigate_page');
  });

  it('★ 开 mcp 包：它的工具从 deny 里消失；旧的没有会话 id 时照旧全开', async () => {
    const { mounted, registered } = mount(servers);

    await call(registered, TOOLBOX_OPEN_TOOL, { targets: ['mcp:chrome'] }, 's-1');

    expect(deniedOf(mounted, 's-1')).not.toContain('mcp__chrome__navigate_page');
    expect(deniedOf(mounted, null)).toEqual([]);
  });
});

const emptyUnit: UnitManifest = {
  id: 'empty-unit',
  title: { zh: '空', en: 'Empty' },
  titleKey: 'empty.unit',
  card: null,
  host: { inject: [], optional: [] },
  tools: [],
};

const pluginUnit: UnitManifest = {
  id: 'plugin:opencli-plugin-grafana',
  skillId: 'grafana',
  title: { zh: 'grafana', en: 'grafana' },
  titleKey: 'grafana.title',
  card: null,
  host: { inject: [], optional: [] },
  tools: [{ name: 'grafana_query', writes: false }],
};

const oddUnit: UnitManifest = {
  id: '中文:乱码',
  title: { zh: '怪名字', en: 'Odd' },
  titleKey: 'odd.title',
  card: null,
  host: { inject: [], optional: [] },
  tools: [{ name: 'odd_query', writes: false }],
};

function providerOf(skillRegistry: { readonly providers: readonly SkillProvider[] }): SkillProvider {
  const provider = skillRegistry.providers[0];
  if (provider === undefined) throw new Error('没有注册 skill provider');
  return provider;
}

describe('模块 skill：/workbench-<unit-id> 只列当前工作区可用、仅用户调用', () => {
  it('注册一个 user-only skill provider', () => {
    const { skillRegistry } = mount();
    expect(providerOf(skillRegistry).name).toBe('workbench');
  });

  it('只给当前工作区可见、有工具的单元；panels、无工具、未启用都没有', async () => {
    const { skillRegistry } = mount([], [offUnit, emptyUnit]);
    const skills = await providerOf(skillRegistry).list({ cwd: dir });
    const board = skills.find((one) => one.name === 'workbench-board-x');

    expect(skills.map((one) => one.name)).toEqual(['workbench', 'workbench-board-x']);
    expect(board?.description).toBe('看板 X');
    expect(board?.invocation).toEqual({ modelInvocable: false, userInvocable: true });
    expect(board?.source).toBe('custom');
    expect(board?.provider).toBe('workbench');
    expect(board?.locator).toBe('board-x');
  });

  it('没有项目：只剩工作台自己的根入口', async () => {
    const { skillRegistry } = mount();
    const provider = providerOf(skillRegistry);
    expect((await provider.list({})).map((one) => one.name)).toEqual(['workbench']);
    expect(
      (await provider.list({ cwd: path.join(os.tmpdir(), 'not-registered') })).map((one) => one.name),
    ).toEqual(['workbench']);
  });

  it('正文只点名模块和工具包，不点名具体工具', async () => {
    const { skillRegistry } = mount();
    const provider = providerOf(skillRegistry);
    const candidates = await provider.list({ cwd: dir });
    const candidate = candidates.find((one) => one.name === 'workbench-board-x');
    if (candidate === undefined) throw new Error('没有 skill');
    const skill = await provider.get(candidate, { cwd: dir });

    expect(skill?.content).toContain('看板 X');
    expect(skill?.content).toContain('unit:board-x');
    expect(skill?.content).not.toContain('workbench_board_x_list');
  });

  it('★ 面板变化：宿主目录失效，并广播一次让浏览器丢掉会话级缓存', () => {
    const { skillRegistry, provided, events } = mount();
    const panels = provided.get(PANELS_SERVICE) as PanelsService | undefined;

    expect(skillRegistry.invalidations).toBe(0);
    panels?.reset(dir);
    expect(skillRegistry.invalidations).toBe(1);
    expect(events).toEqual([{ event: 'plugin-manager/changed', payload: { reason: 'bundle' } }]);
  });

  it('★ 单元花名册变化：也失效、也广播（装上就默认可见的单元不经过面板通知）', () => {
    const { skillRegistry, events, unitsChanged } = mount();

    expect(skillRegistry.invalidations).toBe(0);
    unitsChanged();
    expect(skillRegistry.invalidations).toBe(1);
    expect(events).toEqual([{ event: 'plugin-manager/changed', payload: { reason: 'bundle' } }]);
  });

  it('没有 skills 服务：不订阅花名册，也不广播', () => {
    const { events, unitsChanged } = mount([], [], () => null, false);

    unitsChanged();
    expect(events).toEqual([]);
  });

  it('skills 服务缺失：不炸，也不注册', () => {
    const { skillRegistry } = mount([], [], () => null, false);
    expect(skillRegistry.providers).toEqual([]);
  });

  it('★ 按已装插件合成的单元也给一条 skill：名字取插件名，合法 kebab-case', async () => {
    const { skillRegistry } = mount([], [pluginUnit], () => null, true, [pluginUnit.id]);

    const skills = await providerOf(skillRegistry).list({ cwd: dir });
    const grafana = skills.find((one) => one.name === 'workbench-grafana');

    expect(skills.map((one) => one.name)).toEqual([
      'workbench',
      'workbench-board-x',
      'workbench-grafana',
    ]);
    expect(grafana?.description).toBe('grafana');
    expect(grafana?.locator).toBe(pluginUnit.id);
  });

  it('★ 拼不出合法名字的单元：跳过并记一条警告，不把坏名字发给 dsh', async () => {
    const { skillRegistry, warnings } = mount([], [oddUnit], () => null, true, [oddUnit.id]);

    const skills = await providerOf(skillRegistry).list({ cwd: dir });

    expect(skills.map((one) => one.name)).toEqual(['workbench', 'workbench-board-x']);
    expect(warnings.join('\n')).toContain(oddUnit.id);
  });

  it('★ 根入口 /workbench：只表明意图，正文点 manage / diy-flow，不点具体工具', async () => {
    const { skillRegistry } = mount();
    const provider = providerOf(skillRegistry);
    const root = (await provider.list({})).find((one) => one.name === 'workbench');
    if (root === undefined) throw new Error('没有根入口');

    expect(root.invocation).toEqual({ modelInvocable: false, userInvocable: true });
    expect(root.description).toContain('工作台');

    const skill = await provider.get(root, {});
    expect(skill?.content).toContain('manage');
    expect(skill?.content).toContain('diy-flow');
    expect(skill?.content).not.toContain('workbench_toolbox_open');
  });
});

describe('Desktop 的工具目录', () => {
  it('★ 目录里没有 diy-debug，diy-page 不承诺日志；dsh web 两样都在', () => {
    const desktop = createToolbox({ manifests: () => [], pageDebug: () => false });
    const desktopIds = desktop.catalog().map((pack) => pack.id);

    expect(desktopIds).not.toContain('diy-debug');
    expect(desktop.catalog().find((pack) => pack.id === 'diy-page')?.hint).not.toContain('日志');
    expect(desktop.resolve(['diy-debug']).unknown).toEqual(['diy-debug']);

    const web = createToolbox({ manifests: () => [], pageDebug: () => true });
    expect(web.catalog().map((pack) => pack.id)).toContain('diy-debug');
    expect(web.catalog().find((pack) => pack.id === 'diy-page')?.hint).toContain('日志');
  });
});
