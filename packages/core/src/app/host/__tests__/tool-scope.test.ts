import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import type { RouteTable } from '@dsh-workbench/shared/host-internal/runtime';
import { assembleHostToolScope } from '../tool-scope';

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  delete process.env.DSH_WORKBENCH_HOME;
});

function harness() {
  const root = mkdtempSync(join(tmpdir(), 'wb-host-tool-scope-'));
  roots.push(root);
  process.env.DSH_WORKBENCH_HOME = root;
  const provided: string[] = [];
  const effects: string[] = [];
  const injected: string[] = [];
  const scoped = {
    get: () => undefined,
    provide: (key: string) => {
      provided.push(key);
      return () => {};
    },
    effect: (fn: () => unknown) => {
      const cleanup = fn();
      return typeof cleanup === 'function' ? cleanup : () => undefined;
    },
  };
  const ctx = {
    ...scoped,
    get: () => undefined,
    provide: scoped.provide,
    effect: (fn: () => unknown, label?: string) => {
      effects.push(label ?? '');
      return scoped.effect(fn);
    },
    inject: (keys: string[]) => {
      injected.push(keys.join(','));
    },
    logger: { info: () => {}, warn: () => {} },
  } as unknown as DshHostContext;
  const routes: RouteTable = {};
  const flowAgents = { isChild: () => false } as unknown as Parameters<typeof assembleHostToolScope>[0]['flowAgents'];
  return { ctx, routes, flowAgents, root, provided, effects, injected };
}

describe('assembleHostToolScope', () => {
  it('单独装配出设置、工具面与关闭原因，不依赖整只 apply', () => {
    const { ctx, routes, flowAgents, root, provided, effects, injected } = harness();
    const scope = assembleHostToolScope({ ctx, routes, root, flowAgents, gates: () => [] });
    expect(scope.settings.read()).toMatchObject({ mcpOnDemand: false, includePrerelease: false, diyPresetSource: 'ptc' });
    expect(typeof scope.toolScope.reapply).toBe('function');
    expect(typeof scope.toolScope.apply).toBe('function');
    expect(typeof scope.closedReasonOf).toBe('function');
    expect(scope.closedReasonOf('workbench_market', null)).toBeUndefined();
    expect(provided).toContain('workbenchSettingsStore');
    expect(provided).toContain('workbenchMcpTools');
    expect(effects.some((label) => label.includes('MCP 按需加载开关一变就重算工具面'))).toBe(true);
    expect(injected).toContain('workspaceRegistry');
    expect(Object.keys(routes)).toContain('workbench-settings');
    expect(Object.keys(routes)).toContain('workbench-module-models');
  });
});
