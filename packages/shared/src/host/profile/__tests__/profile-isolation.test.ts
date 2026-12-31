import { describe, expect, it } from 'vitest';
import {
  DATA_ROOT_BLOCK_IDS,
  ISOLATION_BLOCK_IDS,
  ownsWorkbenchRoot,
  rewriteProfileHome,
  staleSandboxOf,
} from '../profile-isolation.js';

describe('profile 隔离层规则', () => {
  it('隔离块名单四个、数据根名单三个（sandbox-policy 只在隔离名单里）', () => {
    expect([...ISOLATION_BLOCK_IDS]).toEqual([
      'session-persistence-jsonl',
      'storage-json',
      'attachment-local',
      'sandbox-policy',
    ]);
    expect([...DATA_ROOT_BLOCK_IDS]).toEqual(['session-persistence-jsonl', 'storage-json', 'attachment-local']);
    expect(ISOLATION_BLOCK_IDS.has('sandbox-policy')).toBe(true);
    expect(DATA_ROOT_BLOCK_IDS.has('sandbox-policy')).toBe(false);
  });

  it('rewriteProfileHome 只改写 workbench 路径：空名 / workbench 原样，子路径与引号风格保留', () => {
    expect(rewriteProfileHome('root: !!js dshHomePath(\'workbench\')', '')).toBe('root: !!js dshHomePath(\'workbench\')');
    expect(rewriteProfileHome('root: !!js dshHomePath(\'workbench\')', 'workbench')).toBe(
      'root: !!js dshHomePath(\'workbench\')',
    );
    expect(rewriteProfileHome('root: !!js dshHomePath(\'workbench\')', 'wb2')).toBe('root: !!js dshHomePath(\'wb2\')');
    expect(rewriteProfileHome('root: !!js dshHomePath("workbench/sessions")', 'wb2')).toBe(
      'root: !!js dshHomePath("wb2/sessions")',
    );
    expect(rewriteProfileHome('root: !!js dshHomePath( \'workbench\' )', 'wb2')).toBe(
      'root: !!js dshHomePath( \'wb2\' )',
    );
    expect(rewriteProfileHome('root: !!js dshHomePath(\'workbench2\')', 'wb2')).toBe(
      'root: !!js dshHomePath(\'workbench2\')',
    );
  });

  it('ownsWorkbenchRoot 认环境变量或旧 workbench 根，不认自定义路径', () => {
    expect(ownsWorkbenchRoot("root: !!js dshHomePath('workbench') + '/sessions'")).toBe(true);
    expect(ownsWorkbenchRoot("root: !!js process.env.DSH_WORKBENCH_HOME + '/x'")).toBe(true);
    expect(ownsWorkbenchRoot('root: /custom/data')).toBe(false);
    expect(ownsWorkbenchRoot("root: !!js dshHomePath('other')")).toBe(false);
  });

  it('staleSandboxOf 只认旧 workbench 的 sandbox-policy 根', () => {
    expect(staleSandboxOf("workspaceRoot: !!js dshHomePath('workbench')")).toBe(true);
    expect(staleSandboxOf("workspaceRoot: !!js process.env.DSH_WORKBENCH_HOME ?? dshHomePath('workbench')")).toBe(true);
    expect(staleSandboxOf("workspaceRoot: !!js dshHomePath('wb2')")).toBe(false);
    expect(staleSandboxOf('workspaceRoot: /custom')).toBe(false);
  });
});
