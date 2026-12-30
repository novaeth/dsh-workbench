import { describe, expect, it } from 'vitest';
import type { DshToolDefinition, DshToolRegistry } from '@dsh-workbench/shared/host-internal/base';
import { mountUnits } from '@/kernel/host/mount-units';
import { createUnitLifecycle } from '@/kernel/host/unit-lifecycle';
import { TOOL_NAMES_SERVICE, createToolNameLedger } from '@/kernel/host/tool-output-budget';
import { hostOf, manifest } from './unit-face-helpers';

describe('mountUnits：mount 抛错时撤回已注册工具', () => {
  it('★ scoped ctx 里注册的工具在 mount 抛错后当场撤回，单元记入 failures', () => {
    const registered = new Set<string>();
    const disposed: string[] = [];
    const tools: DshToolRegistry = {
      register(definition) {
        registered.add(definition.name);
        return () => {
          registered.delete(definition.name);
          disposed.push(definition.name);
        };
      },
    };
    const ctx = {
      get: (name: string) => (name === 'tools' ? tools : undefined),
    } as never;
    const host = hostOf(manifest('boom', { inject: [] }), (deps) => {
      (deps.ctx.get('tools') as DshToolRegistry | undefined)?.register({
        name: 'boom_tool',
        description: '试一下注册期抛错',
        parameters: { type: 'object', properties: {} },
      } as unknown as DshToolDefinition);
      throw new Error('mount 失败');
    });

    const lifecycle = createUnitLifecycle({
      mount: () => mountUnits([host], { ctx, manifests: () => [], workspaceRootOf: async () => null }),
      routes: {},
      renderers: new Map(),
      onFailure: () => {},
      onRecovered: () => {},
      warn: () => {},
    });
    lifecycle.sync([host]);

    expect(disposed).toEqual(['boom_tool']);
    expect(registered.size).toBe(0);
    expect(lifecycle.mountedOf('boom')).toBeUndefined();
    expect(lifecycle.failureOf('boom')?.reason).toContain('mount 失败');
  });

  it('★★ 注册失败的工具不进台账：只有宿主真的收下才记账', () => {
    const names = createToolNameLedger();
    const tools: DshToolRegistry = {
      register() {
        throw new Error('同名工具已经存在');
      },
    };
    const ctx = {
      get: (name: string) =>
        name === 'tools' ? tools : name === TOOL_NAMES_SERVICE ? names : undefined,
    } as never;
    const host = hostOf(manifest('dupe', { inject: [] }), (deps) => {
      (deps.ctx.get('tools') as DshToolRegistry | undefined)?.register({
        name: 'dupe_tool',
        description: '试一下重复注册',
        parameters: { type: 'object', properties: {} },
      } as unknown as DshToolDefinition);
      return { routes: {}, registerTools: () => [] };
    });

    const plan = mountUnits([host], { ctx, manifests: () => [], workspaceRootOf: async () => null });

    expect(names.has('dupe_tool')).toBe(false);
    expect(plan.failed.map((one) => one.id)).toEqual(['dupe']);
  });

  it('★★ 注册成功才记账：台账跟着插件实例走', () => {
    const names = createToolNameLedger();
    const tools: DshToolRegistry = { register: () => () => {} };
    const ctx = {
      get: (name: string) =>
        name === 'tools' ? tools : name === TOOL_NAMES_SERVICE ? names : undefined,
    } as never;
    const host = hostOf(manifest('ok', { inject: [] }), (deps) => ({
      routes: {},
      registerTools: () => {
        (deps.ctx.get('tools') as DshToolRegistry | undefined)?.register({
          name: 'ok_tool',
          description: '正常注册',
          parameters: { type: 'object', properties: {} },
        } as unknown as DshToolDefinition);
        return [];
      },
    }));

    mountUnits([host], { ctx, manifests: () => [], workspaceRootOf: async () => null }).mounted[0]?.result.registerTools();

    expect(names.has('ok_tool')).toBe(true);
  });
});
