import { describe, expect, it } from 'vitest';
import type {
  DshHostContext,
  DshToolDefinition,
  DshToolRegistry,
} from '@dsh-workbench/shared/host-internal/base';
import { createToolbox } from '@/modules/panels/model/tools/toolbox';
import {
  PANELS_TOOL_FAMILY_IDS,
  registerPanelsToolFamilies,
  registerPanelsToolSurface,
  type PanelsToolFamilyId,
  type PanelsToolSurfaceDeps,
} from '@/modules/panels/model/tools/tool-surface';
import { panelsToolDescriptorsOf } from '@/modules/panels/model/tools/panels-tool-descriptors';
import {
  DIY_TOOL_SLOTS,
  diyToolDescriptors,
  diyToolSlotDescriptors,
  type DiyToolSlot,
} from '@/modules/panels/model/diy/diy-tools';
import {
  DIAG_TOOL,
  DIY_BUILD_TOOLS,
  DIY_BUILD_TOOL,
  DIY_DEBUG_TOOLS,
  DIY_DEBUG_START_TOOL,
  DIY_FLOW_TOOLS,
  DIY_GATE_TOOL,
  DIY_LOGS_WATCH_TOOL,
  DIY_PACK_TOOLS,
  DIY_PAGE_TOOLS,
  DIY_PLAN_TOOL,
  DIY_PROBE_TOOLS,
  DIY_PUBLISH_TOOL,
  DIY_RECON_TOOL,
  DIY_RECORD_TOOLS,
  DIY_RECORD_PREPARE_TOOL,
  DIY_SHOW_TOOL,
  DIY_STATE_TOOL,
  DIY_STATUS_TOOL,
  DIY_STEP_TOOL,
  DIY_SURFACE_TOOL,
  DIY_SPEC_TOOL,
  LONG_TASKS_LIST_TOOL,
  LOGS_TOOL,
  MODULES_LIST_TOOL,
  PANELS_LIST_TOOL,
  TOOLBOX_LIST_TOOL,
  TOOLBOX_TOOLS,
} from '@/modules/panels/unit';

const TOOLBOX_CHAR_BUDGET = 259;
const DIAGNOSE_CHAR_BUDGET = 370;
const MANAGE_CHAR_BUDGET = 1590;
const DIY_CHAR_BUDGET = 5900;
const DIY_PACK_BUDGETS = {
  'diy-flow': 1140,
  'diy-probe': 252,
  'diy-build': 1440,
  'diy-page': 2197,
  'diy-debug': 185,
  'diy-record': 700,
} as const;
const DIY_PACK_NAMES = {
  'diy-flow': DIY_FLOW_TOOLS,
  'diy-probe': DIY_PROBE_TOOLS,
  'diy-build': DIY_BUILD_TOOLS,
  'diy-page': DIY_PAGE_TOOLS,
  'diy-debug': DIY_DEBUG_TOOLS,
  'diy-record': DIY_RECORD_TOOLS,
} as const;

type Surface = 'toolbox' | 'manage' | 'diagnose' | 'diy';

function surfaceDeps(): PanelsToolSurfaceDeps {
  const none = {} as never;
  return {
    toolbox: createToolbox({ manifests: () => [] }),
    panels: none,
    market: none,
    readPrereleaseChannels: () => [],
    debug: none,
    previewOf: () => null,
    inferredAuthorOf: async () => undefined,
    state: {} as never,
    record: none,
    deployment: 'web',
    diyRuns: none,
  } as unknown as PanelsToolSurfaceDeps;
}

function toolCtx(options: { readonly bridge?: boolean; readonly withTools?: boolean } = {}) {
  const seen: DshToolDefinition[] = [];
  const infos: string[] = [];
  const registry = {
    register: (definition: DshToolDefinition) => {
      seen.push(definition);
      return () => {};
    },
  };
  const ctx = {
    get: (key: string) => {
      if (key === 'tools') return options.withTools === false ? undefined : (registry as unknown as DshToolRegistry);
      if (key === 'workbenchAdapters') {
        return options.bridge === undefined
          ? undefined
          : ({ runtime: { capabilities: () => ({ browserBridge: options.bridge }) } } as never);
      }
      return undefined;
    },
    logger: { info: (message: string) => infos.push(message), warn: () => {} },
  } as unknown as DshHostContext;
  return { ctx, seen, infos };
}

function registered(surface: Surface): DshToolDefinition[] {
  const { ctx, seen } = toolCtx();
  const deps = surfaceDeps();
  const familyOf: Readonly<Record<Exclude<Surface, 'diy'>, readonly PanelsToolFamilyId[]>> = {
    toolbox: ['toolbox'],
    manage: ['panel', 'market', 'longTask'],
    diagnose: ['diag', 'diagnoseLog'],
  };
  if (surface === 'diy') registerPanelsToolSurface(ctx, deps);
  else registerPanelsToolFamilies(ctx, deps, familyOf[surface]);
  if (surface !== 'diy') return seen;
  const family = new Set<string>(DIY_PACK_TOOLS);
  return seen.filter((tool) => family.has(tool.name));
}

function promptTextOf(tool: DshToolDefinition): string {
  const parameters = tool.parameters as { properties?: Record<string, { description?: string }> };
  const params = Object.values(parameters.properties ?? {}).map((one) => one.description ?? '');
  return [tool.description, ...params].filter((one) => one !== '').join('\n');
}

const ALLOWED_SCHEMA_KEYS = new Set([
  'type',
  'oneOf',
  'properties',
  'required',
  'additionalProperties',
  'items',
  'enum',
  'const',
  'description',
  'title',
  'default',
  'examples',
]);

function schemaKeyOffenders(node: unknown, path: string): string[] {
  if (typeof node !== 'object' || node === null || Array.isArray(node)) return [];
  const record = node as Record<string, unknown>;
  const own = Object.keys(record)
    .filter((key) => !ALLOWED_SCHEMA_KEYS.has(key))
    .map((key) => `${path}.${key}`);
  const properties = record['properties'];
  const nested =
    typeof properties === 'object' && properties !== null
      ? Object.entries(properties as Record<string, unknown>).flatMap(([name, child]) =>
          schemaKeyOffenders(child, `${path}.properties.${name}`),
        )
      : [];
  const items = schemaKeyOffenders(record['items'], `${path}.items`);
  const oneOf = Array.isArray(record['oneOf'])
    ? record['oneOf'].flatMap((child, index) => schemaKeyOffenders(child, `${path}.oneOf[${String(index)}]`))
    : [];
  return [...own, ...nested, ...items, ...oneOf];
}

const TOTAL_OF = (surface: Surface): string =>
  `${String(registered(surface).length)} 把工具 / 共 ${String(
    registered(surface).reduce((sum, tool) => sum + promptTextOf(tool).length, 0),
  )} 字`;

describe('工具面是常驻上下文：话要一句顶一句', () => {
  it('★ 统一 surface 表驱动注册：工具集合与族一致，且按现有注册顺序排列', () => {
    const { ctx, seen } = toolCtx();
    registerPanelsToolSurface(ctx, surfaceDeps());
    const names = seen.map((tool) => tool.name);

    expect([...names].sort()).toEqual(panelsToolDescriptorsOf().map((descriptor) => descriptor.name).sort());
    const order = [
      TOOLBOX_LIST_TOOL,
      DIAG_TOOL,
      LOGS_TOOL,
      PANELS_LIST_TOOL,
      MODULES_LIST_TOOL,
      DIY_STATUS_TOOL,
      DIY_SURFACE_TOOL,
      DIY_RECON_TOOL,
      DIY_SPEC_TOOL,
      DIY_LOGS_WATCH_TOOL,
      DIY_STATE_TOOL,
      DIY_DEBUG_START_TOOL,
      DIY_SHOW_TOOL,
      DIY_BUILD_TOOL,
      DIY_GATE_TOOL,
      DIY_PUBLISH_TOOL,
      DIY_PLAN_TOOL,
      DIY_STEP_TOOL,
      DIY_RECORD_PREPARE_TOOL,
      LONG_TASKS_LIST_TOOL,
    ];
    const positions = order.map((name) => names.indexOf(name));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect([...positions].sort((left, right) => left - right)).toEqual(positions);
    expect(PANELS_TOOL_FAMILY_IDS).toHaveLength(18);
  });

  it('DIY 工具按具名槽消费：每个 descriptor 恰好落在一个槽里', () => {
    const slots = Object.keys(DIY_TOOL_SLOTS) as DiyToolSlot[];
    const picked = slots.flatMap((slot) => diyToolSlotDescriptors(slot));
    expect(picked.map((descriptor) => descriptor.name).sort()).toEqual(
      diyToolDescriptors.map((descriptor) => descriptor.name).sort(),
    );
    expect(new Set(picked.map((descriptor) => descriptor.name)).size).toBe(diyToolDescriptors.length);
    for (const slot of slots) {
      expect(diyToolSlotDescriptors(slot).map((descriptor) => descriptor.name)).toEqual(DIY_TOOL_SLOTS[slot]);
    }
  });

  it('★ 浏览器桥关闭：browser 族不注册，其余族照旧（logs 仍在）', () => {
    const { ctx, seen } = toolCtx({ bridge: false });
    registerPanelsToolSurface(ctx, surfaceDeps());
    const names = new Set(seen.map((tool) => tool.name));

    expect(names.has(DIY_STATE_TOOL)).toBe(false);
    expect(names.has(DIY_LOGS_WATCH_TOOL)).toBe(true);
    expect(names.has(DIY_STATUS_TOOL)).toBe(true);
  });

  it('缺 tools 服务：不注册并打出跳过日志', () => {
    const { ctx, seen, infos } = toolCtx({ withTools: false });
    expect(registerPanelsToolSurface(ctx, surfaceDeps())).toEqual([]);
    expect(seen).toEqual([]);
    expect(infos).toContain('[dsh-workbench] 没有 tools 服务，跳过面板工具注册');
  });

  it('★ 参数 schema 只用 dsh 认的关键字（多一个 maxLength / pattern 这种：整把工具注册当场被判 UNSUPPORTED_SCHEMA，夹具里看不出来）', () => {
    const offenders = (['toolbox', 'manage', 'diy'] as const).flatMap((surface) =>
      registered(surface).flatMap((tool) => schemaKeyOffenders(tool.parameters, tool.name)),
    );

    expect(offenders).toEqual([]);
  });
  it('★ 默认工具面 = 三把控制工具（list / open / close），描述与参数说明按实测钉住：2026-11-08 开工具包之后，常驻面从 manage 那一包 20 把收到这里（ADR-0020 的装配期收窄 + 工具包按需）', () => {
    const tools = registered('toolbox');
    const total = tools.reduce((sum, tool) => sum + promptTextOf(tool).length, 0);

    expect(tools.map((tool) => tool.name)).toEqual([...TOOLBOX_TOOLS]);
    expect(total, `${TOTAL_OF('toolbox')} / 预算 ${String(TOOLBOX_CHAR_BUDGET)}`).toBeLessThanOrEqual(
      TOOLBOX_CHAR_BUDGET,
    );
  });

  it('★ list 描述只留发现：优先级那句住在系统提示词段（workbench:tool-priority），工具面不重复（2026-11-26）', () => {
    const description = registered('toolbox').find((tool) => tool.name === TOOLBOX_LIST_TOOL)?.description ?? '';

    expect(description).toContain('列出工作台工具包');
    expect(description).toContain('不确定开哪个包');
    expect(description).not.toContain('优先用工作台工具');
  });

  it('★ diagnose 包：诊断记录 + 运行日志两把；开包才付这份钱', () => {
    const tools = registered('diagnose');
    const total = tools.reduce((sum, tool) => sum + promptTextOf(tool).length, 0);

    expect(tools).toHaveLength(2);
    expect(total, `${TOTAL_OF('diagnose')} / 预算 ${String(DIAGNOSE_CHAR_BUDGET)}`).toBeLessThanOrEqual(
      DIAGNOSE_CHAR_BUDGET,
    );
  });

  it('★ manage 包：面板 6 + 模块 9 + 市场 3 + 长任务 2，共 21 把；开包才付这份钱', () => {
    const tools = registered('manage');
    const total = tools.reduce((sum, tool) => sum + promptTextOf(tool).length, 0);

    expect(tools).toHaveLength(21);
    expect(total, `${TOTAL_OF('manage')} / 预算 ${String(MANAGE_CHAR_BUDGET)}`).toBeLessThanOrEqual(
      MANAGE_CHAR_BUDGET,
    );
  });

  it('★ 拆包前的 DIY 族全量：44 把（含 plan / step 与借自 manage 的 7 把）；现在默认只付 diy-flow 这份', () => {
    const tools = registered('diy');
    const total = tools.reduce((sum, tool) => sum + promptTextOf(tool).length, 0);

    expect(tools.map((tool) => tool.name).sort()).toEqual([...DIY_PACK_TOOLS].sort());
    expect(total, `${TOTAL_OF('diy')} / 预算 ${String(DIY_CHAR_BUDGET)}`).toBeLessThanOrEqual(
      DIY_CHAR_BUDGET,
    );
  });

  it('★ 每个 DIY 子包各有预算；每个包声明的工具都真的注册到了（漏注册 = 预算没约束到真实面）', () => {
    const tools = registered('diy');
    const present = new Set(tools.map((tool) => tool.name));
    const packed = new Set(Object.values(DIY_PACK_NAMES).flat());
    expect([...DIY_PACK_TOOLS].filter((name) => !packed.has(name)), '有 DIY 工具没归到任何子包').toEqual([]);

    for (const id of Object.keys(DIY_PACK_NAMES) as Array<keyof typeof DIY_PACK_NAMES>) {
      const budget = DIY_PACK_BUDGETS[id];
      expect(budget, `${id} 没有预算`).toBeDefined();
      const names: readonly string[] = DIY_PACK_NAMES[id];
      expect(names.filter((name) => !present.has(name)), `${id} 有工具没注册到`).toEqual([]);
      const packTools = tools.filter((tool) => names.includes(tool.name));
      const total = packTools.reduce((sum, tool) => sum + promptTextOf(tool).length, 0);
      expect(total, `${id} / 预算 ${String(budget)}`).toBeLessThanOrEqual(budget as number);
    }

    const flowNames = new Set<string>(DIY_FLOW_TOOLS);
    const flowTotal = tools
      .filter((tool) => flowNames.has(tool.name))
      .reduce((sum, tool) => sum + promptTextOf(tool).length, 0);
    expect(flowTotal).toBeLessThanOrEqual(DIY_PACK_BUDGETS['diy-flow']);
    expect(flowTotal).toBeLessThan(DIY_CHAR_BUDGET / 4);
  });

  it('每把工具都有描述（空描述 = 模型只能靠名字猜）', () => {
    const empty = (['toolbox', 'manage', 'diy'] as const)
      .flatMap((surface) => registered(surface))
      .filter((tool) => tool.description.trim() === '')
      .map((tool) => tool.name);

    expect(empty).toEqual([]);
  });

  it('★ 控制工具的 schema 里没有 `action`（ADR-0046：一个动词一把，多路复用会在一个 schema 里混读与写）', () => {
    const withAction = registered('toolbox')
      .filter((tool) => 'action' in ((tool.parameters as { properties?: Record<string, unknown> }).properties ?? {}))
      .map((tool) => tool.name);

    expect(withAction).toEqual([]);
  });
});
