import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createFakeHostContext,
  fakeDshPackage,
  fakeKit,
  fakeReact,
  probeClientApply,
  probeHostApply,
} from '../module-face-probe.js';

const roots: string[] = [];

function tempFile(name: string, source: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'wb-face-probe-'));
  roots.push(dir);
  const file = join(dir, name);
  writeFileSync(file, source, 'utf8');
  return file;
}

function hostOf(body: string): string {
  return tempFile('host.mjs', body);
}

function clientOf(body: string): string {
  return tempFile('client.js', `window.__ModuleLoader__.load({ id: '@demo/module', factory: (require) => { ${body} } });`);
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('宿主面 apply 探针', () => {
  it('导出 apply 并登记面时交出登记对象，没有问题', async () => {
    const file = hostOf(`
      export function apply(ctx) {
        ctx.get('workbenchUnits').register({ unit: 'demo', mount: () => ({ routes: {}, registerTools: () => [] }) });
      }
    `);

    const result = await probeHostApply(file);
    expect(result.problems).toEqual([]);
    expect((result.face as { readonly unit?: unknown }).unit).toBe('demo');
  });

  it('产物不存在时回 missing', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wb-face-probe-'));
    roots.push(dir);
    const result = await probeHostApply(join(dir, 'dist', 'host.js'));
    expect(result.face).toBeUndefined();
    expect(result.problems.map((problem) => problem.kind)).toEqual(['missing']);
  });

  it('没有导出 apply 时回 export', async () => {
    const result = await probeHostApply(hostOf('export const value = 1;'));
    expect(result.face).toBeUndefined();
    expect(result.problems.map((problem) => problem.kind)).toEqual(['export']);
  });

  it('apply 抛出异常时带出原错误信息', async () => {
    const result = await probeHostApply(hostOf(`export function apply() { throw new Error('boom'); }`));
    expect(result.face).toBeUndefined();
    expect(result.problems).toEqual([{ kind: 'apply', message: 'boom' }]);
  });

  it('apply 没有登记宿主面时回 register', async () => {
    const result = await probeHostApply(hostOf('export function apply() {}'));
    expect(result.face).toBeUndefined();
    expect(result.problems.map((problem) => problem.kind)).toEqual(['register']);
  });

  it('产物 import 不存在的依赖时不静默通过', async () => {
    const result = await probeHostApply(
      hostOf(`import 'missing-face-probe-dep'; export function apply() {}`),
    );
    expect(result.face).toBeUndefined();
    expect(result.problems.map((problem) => problem.kind)).toEqual(['import']);
    expect(result.problems[0]?.message).toContain('missing-face-probe-dep');
  });
});

describe('浏览器侧 apply 探针', () => {
  it('载入产物、配浏览器 ctx 并交出登记对象', () => {
    const file = clientOf(`return { apply(ctx) { ctx.get('workbenchUnits').registerUnit({ unit: 'demo' }); } };`);

    const result = probeClientApply(file);
    expect(result.problems).toEqual([]);
    expect((result.registered as { readonly unit?: unknown }).unit).toBe('demo');
  });

  it('调用方可以给 kit 工厂与 window.location', () => {
    const file = clientOf(`
      const kit = require('@dsh-workbench/core/client').kit;
      return {
        apply(ctx) {
          ctx.get('workbenchUnits').registerUnit({ unit: 'demo', kit, href: window.location.href });
        },
      };
    `);

    const result = probeClientApply(file, {
      kit: () => ({ marker: 'custom' }),
      location: { search: '', href: 'http://example.test/demo/' },
    });
    expect(result.problems).toEqual([]);
    expect(result.registered).toEqual({
      unit: 'demo',
      kit: { marker: 'custom' },
      href: 'http://example.test/demo/',
    });
  });

  it('产物没有调用 __ModuleLoader__.load() 时报装载错误', () => {
    const result = probeClientApply(tempFile('client.js', 'const x = 1;'));
    expect(result.registered).toBeUndefined();
    expect(result.problems).toEqual([{ kind: 'load', message: 'client.js 没有调用 __ModuleLoader__.load()' }]);
  });

  it('require 了没有桩的外部依赖时按现行信息失败', () => {
    const file = clientOf("require('moment'); return { apply() {} };");
    const result = probeClientApply(file);
    expect(result.registered).toBeUndefined();
    expect(result.problems).toEqual([
      { kind: 'load', message: '产物 require 了没有桩的外部依赖：moment' },
    ]);
  });

  it('没有导出 apply 时回 export', () => {
    const result = probeClientApply(clientOf('return {};'));
    expect(result.registered).toBeUndefined();
    expect(result.problems.map((problem) => problem.kind)).toEqual(['export']);
  });

  it('apply 抛出异常时带出原错误信息', () => {
    const result = probeClientApply(clientOf(`return { apply() { throw new Error('boom'); } };`));
    expect(result.registered).toBeUndefined();
    expect(result.problems).toEqual([{ kind: 'apply', message: 'boom' }]);
  });

  it('apply 没有登记单元时回 register', () => {
    const result = probeClientApply(clientOf('return { apply() {} };'));
    expect(result.registered).toBeUndefined();
    expect(result.problems.map((problem) => problem.kind)).toEqual(['register']);
  });
});

describe('假宿主基础与桩', () => {
  it('createFakeHostContext 提供 get / effect / logger / provide', () => {
    const cleanups: Array<() => void> = [];
    const ctx = createFakeHostContext({
      services: { answer: 42 },
      onEffect: (cleanup) => cleanups.push(cleanup),
    });
    expect(ctx.get('answer')).toBe(42);
    expect(ctx.get('missing')).toBeUndefined();

    const cleanup = (): void => {};
    ctx.effect(() => cleanup);
    expect(cleanups).toEqual([cleanup]);

    ctx.provide?.('added', 'value');
    expect(ctx.get('added')).toBe('value');
    expect(typeof ctx.logger?.info).toBe('function');
    expect(typeof ctx.logger?.warn).toBe('function');
  });

  it('假的 React / kit / dsh 包都给出可渲染桩', () => {
    const react = fakeReact();
    const createElement = react.createElement as (
      type: unknown,
      props: unknown,
      ...children: unknown[]
    ) => { readonly type?: unknown; readonly props?: unknown; readonly children?: readonly unknown[] };
    expect(createElement('p', null, 'x')).toEqual({ type: 'p', props: {}, children: ['x'] });

    const kit = fakeKit();
    const components = kit.components as Record<string, (props: unknown) => unknown>;
    expect(components['Card']?.({ children: 'x' })).toEqual({
      type: 'stub:Card',
      props: { children: 'x' },
      children: ['x'],
    });

    const dsh = fakeDshPackage();
    expect(dsh['Button']).toEqual(expect.any(Function));
    const button = dsh['Button'] as (props: unknown) => unknown;
    expect(button({ children: 'x' })).toEqual({ type: 'stub:dsh', props: { children: 'x' }, children: ['x'] });
  });
});
