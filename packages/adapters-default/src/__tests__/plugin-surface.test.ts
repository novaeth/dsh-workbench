import { describe, expect, it } from 'vitest';
import { createSeam } from '@dsh-workbench/shared/host-internal/seam';
import { createFakeShell } from '@dsh-workbench/shared/testing';
import { createPluginSurface } from '../plugin-surface.js';

const registry = { registerPlugin: () => () => {} };

function surfaceOf(seam?: ReturnType<typeof createSeam>) {
  return createPluginSurface({
    ...(seam === undefined ? {} : { seam }),
    command: 'opencli',
    declaredPluginCommands: () => new Map([['inventory', new Set(['build'])]]),
  });
}

describe('默认适配器集合的插件面', () => {
  it('没有执行缝时 createUnits 直接拒绝，不返回半成品', () => {
    const surface = surfaceOf();
    expect(surface.declaredPluginCommands?.('profile')).toEqual(new Map([['inventory', new Set(['build'])]]));
    expect(() => surface.createUnits({ registry, rows: () => [], declared: () => new Set() })).toThrow(
      '没有执行缝',
    );
  });

  it('有执行缝时按入参带出可选工具名与日志', () => {
    const shell = createFakeShell([{ stdout: '[]' }]);
    const surface = surfaceOf(createSeam({ shell: shell.shell, runtimeRoot: '/tmp/wb-plugin-surface-test' }));
    const base = { registry, rows: () => [], declared: () => new Set<string>() };
    expect(() => surface.createUnits(base)).not.toThrow();
    expect(() =>
      surface.createUnits({
        ...base,
        toolNames: () => new Set(['inventory_build']),
        logger: { info: () => {}, warn: () => {} },
      }),
    ).not.toThrow();
    expect(typeof surface.declarationLookup).toBe('function');
  });
});
