import { describe, expect, it } from 'vitest';
import type { HostCapabilities } from '@dsh-workbench/shared';
import { platformTextOf } from '@/shared/api/host/diy-recon/diy-surface';
import { surfaceToolDescriptors } from '../diy/diy-surface';
import { panelsToolDefinitionOf } from '../tools/tool-registry-guard';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/dsh';
import { registerPanelsToolSurface } from '../tools/tool-surface';
import { DIY_SURFACE_TOOL, READ_TOOLS, WRITE_TOOLS } from '../../unit';
import { surfaceCoreRoot } from '@/shared/api/host/diy/diy-deps';
import { createPublicTypeMemo, renderTypeText } from '@/shared/api/host/diy-recon/diy-types';

const surfaceTool = (ctx: DshHostContext) => panelsToolDefinitionOf(surfaceToolDescriptors[0]!, { ctx });

describe('workbench_diy_surface · 工具形状', () => {
  it('★ 名字是那一把、四个参数（name / scope / bucket / all），scope 只认五个面，而且只归读侧（不写东西、不用点头）', () => {
    const tool = surfaceTool({} as never);

    expect(tool.name).toBe(DIY_SURFACE_TOOL);
    expect(tool.description.length).toBeGreaterThan(10);
    const properties = (tool.parameters as { properties: Record<string, { enum?: readonly string[] }> }).properties;
    expect(Object.keys(properties)).toEqual(['name', 'scope', 'bucket', 'all']);
    expect(properties['scope']?.enum).toEqual(['kit', 'primitives', 'tokens', 'platform', 'deps']);
    expect(READ_TOOLS).toContain(DIY_SURFACE_TOOL);
    expect(WRITE_TOOLS).not.toContain(DIY_SURFACE_TOOL);
  });

  it('★ 描述给得出「什么时候用」：写模块界面前取那件的声明与 JSDoc，配色前取令牌', () => {
    const description = surfaceTool({} as never).description;

    expect(description).toContain('JSDoc');
    expect(description).toContain('props');
    expect(description).toContain('令牌');
  });

  it('name 支持逗号 / 空白分隔多个，一次回多段', async () => {
    const ctx = {
      get: (key: string) =>
        key === 'workspaceRegistry'
          ? {
              resolveByPath: async () => ({ defaultEnvironmentId: process.cwd(), title: 'x' }),
              environments: { mainDirectory: (id: string) => id },
            }
          : undefined,
    } as never;
    const exec = { agent: { session: { header: { cwd: process.cwd() } } } } as never;
    const out = (await surfaceTool(ctx).execute({ name: 'seam, ai', scope: 'deps' }, exec)) as {
      names?: readonly string[];
      text?: string;
    };
    expect(out.names).toEqual(['seam', 'ai']);
    expect(out.text).toContain('seam →');
    expect(out.text).toContain('ai →');
  });

  it('★ 公开类型能答出声明与 JSDoc：CardProps / ApprovalPlanData / UnitMountDeps', () => {
    const root = surfaceCoreRoot();
    expect(root).not.toBeNull();

    for (const name of ['CardProps', 'ApprovalPlanData', 'UnitMountDeps']) {
      const fact = createPublicTypeMemo().fact(name, root, []);
      expect(fact, name).not.toBeNull();
      if (fact === null) throw new Error(`缺公开类型 ${name}`);
      const text = renderTypeText(fact);
      expect(text, name).toContain(name);
      expect(text, name).toContain('/**');
    }
  });

  it('注册恰好一把，并回一个能撤销的 disposer', () => {
    const seen: Array<{ name?: string }> = [];
    const tools = {
      register: (definition: { name?: string }) => {
        seen.push(definition);
        return () => {};
      },
    };

    const ctx = { get: (key: string) => (key === 'tools' ? tools : undefined), logger: { info: () => {}, warn: () => {} } };
    const disposers = registerPanelsToolSurface(ctx as never, {} as never, ['surface']);

    expect(seen.map((one) => one.name)).toEqual([DIY_SURFACE_TOOL]);
    expect(disposers).toHaveLength(1);
    expect(typeof disposers[0]).toBe('function');
  });
});

describe('workbench_diy_surface · platform 说清这台机器', () => {
  const capabilities: HostCapabilities = {
    fileManager: 'finder',
    pageDebug: true,
    siteExplore: true,
    recording: true,
    browserWake: false,
    selfUpdateCli: 'path-dsh',
    safeMode: false,
    moduleCommandSandbox: true,
  };

  it('★ 先给 deployment / runtime / profile，再列能力', () => {
    const text = platformTextOf({ deployment: 'web', runtime: 'node', profile: 'workbench', capabilities });

    expect(text.split('\n')[0]).toBe('deployment: web（node；profile workbench）');
    expect(text).toContain('pageDebug: true');
    expect(text).toContain('siteExplore: true');
    expect(text).toContain('fileManager: finder');
    expect(text).toContain('selfUpdateCli: path-dsh');
    expect(text).not.toContain('不提供');
  });

  it('★ Desktop：页面调试与日志没有，页面工具只剩带站点地址的 read=', () => {
    const text = platformTextOf({
      deployment: 'desktop',
      runtime: 'electron',
      profile: 'desktop',
      capabilities: { ...capabilities, pageDebug: false, browserWake: true, selfUpdateCli: 'desktop-cli', safeMode: true },
    });

    expect(text).toContain('deployment: desktop（electron；profile desktop）');
    expect(text).toContain('页面调试 / 日志：不提供');
    expect(text).toContain('read=');
  });
});
