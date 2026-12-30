import { describe, expect, it, vi } from 'vitest';
import type { RouteTable } from '@dsh-workbench/shared/host-internal/runtime';
import type { ContextRenderer, UnitMountResult } from '@dsh-workbench/shared/host-internal/unit';
import type { MountedUnit } from '../mount-units';
import type { HostUnit } from '../unit-registry';
import { claimsOf, createClaimTable, type UnitClaim } from '../unit-claims';

function hostOf(unit: string): HostUnit {
  return { unit, manifest: { id: unit }, face: {} } as unknown as HostUnit;
}

function itemOf(unit: string, result: Partial<UnitMountResult> = {}): MountedUnit {
  return {
    host: hostOf(unit),
    result: { routes: {}, registerTools: () => [], ...result },
    readiness: { canMount: true, missingHard: [], missingSoft: [] },
    declaredNotes: new Set(),
    rollbackTools: () => undefined,
    disposeLongTasks: () => undefined,
  };
}

function places(): { readonly routes: RouteTable; readonly renderers: Map<string, ContextRenderer> } {
  return { routes: {}, renderers: new Map<string, ContextRenderer>() };
}

const gate = {
  deniedTools: () => [],
  subscribe: () => (): void => undefined,
};

const provision = { handle: () => ({ ok: true }) };

describe('claimsOf：一台单元认领哪些资源', () => {
  it('六类资源各生成一条认领，顺序是路由 → 偏好 → 动作 → 闸门 → 供给 → 对话 kind', () => {
    const item = itemOf('a', {
      routes: { a: () => 'a', 'a/one': () => 'one' },
      prefs: { resource: 'pref', handle: () => undefined },
      actions: [{ resource: 'act', handle: () => undefined }],
      gate,
      provision,
      context: { kinds: ['ref', 'note'], render: () => 'x' },
    });
    const claims = claimsOf(item, places());
    expect(claims.map((one) => `${one.kind}:${one.key}`)).toEqual([
      'route:a',
      'route:a/one',
      'pref:pref',
      'action:act',
      'gate:gate',
      'provision:provision',
      'context:ref',
      'context:note',
    ]);
  });

  it('什么都没声明 → 一条认领也没有', () => {
    expect(claimsOf(itemOf('a'), places())).toEqual([]);
  });

  it('apply / undo 只动外部资源表：路由写进 routes、对话写进 renderers', () => {
    const store = places();
    const handler = (): unknown => 'a';
    const render = (): string => 'rendered';
    const item = itemOf('a', {
      routes: { a: handler },
      prefs: { resource: 'pref', handle: () => undefined },
      context: { kinds: ['ref'], render },
    });
    const table = createClaimTable();
    const claims = claimsOf(item, store);
    expect(table.conflictOf(claims)).toBeUndefined();
    table.apply('a', claims);
    expect(store.routes['a']).toBe(handler);
    expect(store.renderers.get('ref')?.({ kind: 'ref', parts: ['x'] })).toEqual(expect.anything());
    table.release('a');
    expect(store.routes['a']).toBeUndefined();
    expect(store.renderers.has('ref')).toBe(false);
  });
});

describe('冲突判定：七句文案逐字', () => {
  it('路由命名空间不在自己那一格 → 拒绝文案', () => {
    const table = createClaimTable();
    const claims = claimsOf(itemOf('a', { routes: { 'b/x': () => 'x' } }), places());
    expect(table.conflictOf(claims)).toBe(
      '路由名要住在自己那一格的命名空间里（a 或 a/…）：b/x 不属于 a —— 装 / 升 / 卸时点名不到它，那个模块的数据会停在旧值',
    );
  });

  it('路由名冲突（另一个模块占着同名路由）', () => {
    const table = createClaimTable();
    table.apply('a', claimsOf(itemOf('a', { routes: { 'a/b': () => 'x' } }), places()));
    const claims = claimsOf(itemOf('a/b', { routes: { 'a/b': () => 'y' } }), places());
    expect(table.conflictOf(claims)).toBe('路由名冲突：a/b 由模块 a 与 a/b 同时声明');
  });

  const clashes: ReadonlyArray<{
    readonly name: string;
    readonly first: Partial<UnitMountResult>;
    readonly second: Partial<UnitMountResult>;
    readonly message: string;
  }> = [
    {
      name: '偏好资源',
      first: { prefs: { resource: 'res', handle: () => undefined } },
      second: { prefs: { resource: 'res', handle: () => undefined } },
      message: '偏好资源名冲突：res 由模块 a 与 b 同时声明',
    },
    {
      name: '动作资源',
      first: { actions: [{ resource: 'res', handle: () => undefined }] },
      second: { actions: [{ resource: 'res', handle: () => undefined }] },
      message: '动作资源名冲突：res 由模块 a 与 b 同时声明',
    },
    {
      name: '启停闸门单主',
      first: { gate },
      second: { gate },
      message: '启停闸门只能有一个提供者，现在是：a、b',
    },
    {
      name: '机器供给单主',
      first: { provision },
      second: { provision },
      message: '机器供给只能有一个提供者，现在是：a、b',
    },
    {
      name: '对话 kind',
      first: { context: { kinds: ['ref'], render: () => 'x' } },
      second: { context: { kinds: ['ref'], render: () => 'y' } },
      message: '对话引用的 kind 冲突：ref 由模块 a 与 b 同时认领',
    },
  ];

  it.each(clashes)('$name：后来者被挡下，文案逐字', ({ first, second, message }) => {
    const table = createClaimTable();
    const mine = claimsOf(itemOf('a', first), places());
    expect(table.conflictOf(mine)).toBeUndefined();
    table.apply('a', mine);
    const theirs = claimsOf(itemOf('b', second), places());
    expect(table.conflictOf(theirs)).toBe(message);
  });

  it.each(clashes)('$name：原主释放后补位成功', ({ first, second }) => {
    const table = createClaimTable();
    table.apply('a', claimsOf(itemOf('a', first), places()));
    table.release('a');
    const theirs = claimsOf(itemOf('b', second), places());
    expect(table.conflictOf(theirs)).toBeUndefined();
    table.apply('b', theirs);
  });

  it('同名不同类不算冲突：路由与偏好资源可以同名', () => {
    const table = createClaimTable();
    table.apply('a', claimsOf(itemOf('a', { routes: { a: () => 'x' } }), places()));
    const claims = claimsOf(itemOf('b', { prefs: { resource: 'a', handle: () => undefined } }), places());
    expect(table.conflictOf(claims)).toBeUndefined();
    table.apply('b', claims);
    expect(table.ownerOf('a')).toBe('b');
  });

  it('先撞上哪条报哪条：命名空间先于路由冲突，路由先于偏好', () => {
    const table = createClaimTable();
    table.apply('a', claimsOf(itemOf('a', { prefs: { resource: 'res', handle: () => undefined } }), places()));
    const claims = claimsOf(
      itemOf('b', { routes: { 'c/out': () => 'x' }, prefs: { resource: 'res', handle: () => undefined } }),
      places(),
    );
    expect(table.conflictOf(claims)).toContain('路由名要住在自己那一格的命名空间里');
  });
});

describe('建表 / 释放', () => {
  it('release 按认领逆序 undo', () => {
    const order: string[] = [];
    const claimOf = (key: string): UnitClaim => ({
      kind: 'pref',
      key,
      apply: () => {
        order.push(`apply:${key}`);
      },
      undo: () => {
        order.push(`undo:${key}`);
      },
    });
    const table = createClaimTable();
    table.apply('a', [claimOf('one'), claimOf('two'), claimOf('three')]);
    table.release('a');
    expect(order).toEqual([
      'apply:one',
      'apply:two',
      'apply:three',
      'undo:three',
      'undo:two',
      'undo:one',
    ]);
  });

  it('没认领过的单元释放是空操作；重复释放只回滚一次', () => {
    const undo = vi.fn();
    const table = createClaimTable();
    table.release('nobody');
    table.apply('a', [{ kind: 'pref', key: 'x', apply: () => undefined, undo }]);
    table.release('a');
    table.release('a');
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it('ownerOf：同名后认领者覆盖；先释放的不删后来者', () => {
    const table = createClaimTable();
    table.apply('a', claimsOf(itemOf('a', { prefs: { resource: 'res', handle: () => undefined } }), places()));
    expect(table.ownerOf('res')).toBe('a');
    table.apply('b', claimsOf(itemOf('b', { prefs: { resource: 'res', handle: () => undefined } }), places()));
    expect(table.ownerOf('res')).toBe('b');
    table.release('a');
    expect(table.ownerOf('res')).toBe('b');
    table.release('b');
    expect(table.ownerOf('res')).toBeUndefined();
  });

  it('ownerOf 只认路由 / 偏好 / 动作：闸门、供给、kind 不进这名册', () => {
    const table = createClaimTable();
    table.apply(
      'a',
      claimsOf(itemOf('a', { gate, provision, context: { kinds: ['ref'], render: () => 'x' } }), places()),
    );
    expect(table.ownerOf('gate')).toBeUndefined();
    expect(table.ownerOf('provision')).toBeUndefined();
    expect(table.ownerOf('ref')).toBeUndefined();
  });

  it('被后来者盖住的认领：先释放的不删别人的路由，后来者释放才删', () => {
    const store = places();
    const table = createClaimTable();
    const first = claimsOf(itemOf('a', { routes: { a: () => 'a' } }), store);
    const second = claimsOf(itemOf('a', { routes: { a: () => 'b' } }), store);
    table.apply('a', first);
    table.apply('b', second);
    table.release('a');
    expect(store.routes['a']).toBeDefined();
    expect(table.ownerOf('a')).toBe('b');
    table.release('b');
    expect(store.routes['a']).toBeUndefined();
    expect(table.ownerOf('a')).toBeUndefined();
  });
});