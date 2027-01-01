import { describe, expect, it } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Translate } from '@dsh-workbench/shared';
import { dictionaries } from '@dsh-workbench/shared';
import { marketActOf } from '../../market/market-state/market-act';
import type { MarketFailure, MarketRow } from '../../market/market-rows/market-row-types';
import { MarketRowFailure } from '../../market/market-sections/market-section';
import { marketFailureSeatOf } from '../../market/failure/market-failure-seat';
import { toastTextOf } from '../../market/market-rows/market-view-text';
import { rowOf as baseRowOf } from '../../market/__tests__/row-fixture';

function seatsOf() {
  return {
    setPending: () => undefined,
    setHeld: () => undefined,
    setConfirming: () => undefined,
    setFailed: () => undefined,
    setNotice: () => undefined,
  };
}

function rowOf(id: string): MarketRow {
  return baseRowOf({
    id,
    kind: 'plugin',
    titleKey: 'panels.market.sectionPlugins',
    pkg: id,
    canUpdate: true,
    canUninstall: true,
  });
}

function actOf(rows: readonly MarketRow[]) {
  const reloads: unknown[] = [];
  const sent: unknown[] = [];
  const act = marketActOf({
    t: ((key: string) => key) as never,
    rowOf: (id) => rows.find((row) => row.id === id),
    seats: seatsOf(),
    send: async (body) => {
      sent.push(body);
      return { ok: true, value: undefined } as never;
    },
    onChanged: (options) => reloads.push(options),
  });
  return { act, reloads, sent };
}

describe('装/更新：把市场条目已知的形态一起交上去', () => {
  function moduleRowOf(market: Record<string, unknown>, titleKey = 'panels.market.sectionModules'): MarketRow {
    return baseRowOf({
      id: 'mod',
      kind: 'module',
      titleKey,
      pkg: '@t/mod',
      state: 'outdated',
      canUpdate: true,
      market: {
        pkg: '@t/mod',
        unit: 'mod',
        version: '1.2.0',
        sourceId: 's1',
        sourceLabel: 's1',
        source: {
          type: 'git',
          url: 'https://host/org/repo.git',
          commit: 'a'.repeat(40),
          path: 'packages/@t/mod',
        },
        ...market,
      },
    });
  }

  it('★ 更新依赖：按模块声明的每条过期依赖逐个发，不是发模块 id', async () => {
    const row = baseRowOf({
      id: 'mod',
      titleKey: 'panels.market.sectionModules',
      pkg: '@t/mod',
      state: 'outdated',
      canUpdate: true,
      updateDependency: true,
      dependencyIds: ['extension:a', 'lib:b'],
    });
    const { act, sent } = actOf([row]);

    await act('mod', 'update-dependency');

    expect(sent).toHaveLength(2);
    expect(sent[0]).toMatchObject({
      action: 'update-dependency',
      id: 'extension:a',
      verb: 'update-deps',
      origin: 'mod',
    });
    expect(sent[1]).toMatchObject({
      action: 'update-dependency',
      id: 'lib:b',
      verb: 'update-deps',
      origin: 'mod',
    });
    expect(typeof (sent[0] as { requestId?: string }).requestId).toBe('string');
    expect((sent[0] as { requestId?: string }).requestId).toBe((sent[1] as { requestId?: string }).requestId);
  });

  it('★ 本机已有：装依赖那一发的 verb 是 install-deps，和「安装」分开', async () => {
    const local = baseRowOf({
      id: 'mod',
      titleKey: 'panels.market.sectionModules',
      pkg: '@t/mod',
      local: true,
    });
    const fresh = baseRowOf({
      id: 'mod',
      titleKey: 'panels.market.sectionModules',
      pkg: '@t/mod',
    });

    const deps = actOf([local]);
    await deps.act('mod', 'install');
    const first = actOf([fresh]);
    await first.act('mod', 'install');

    expect(deps.sent[0]).toMatchObject({ action: 'install', verb: 'install-deps' });
    expect(first.sent[0]).toMatchObject({ action: 'install', verb: 'install' });
  });

  it('★ 条目说是工作台模块 → install-version 带上 route=module', async () => {
    const { act, sent } = actOf([moduleRowOf({ route: 'module' }, 'ArgoCD')]);

    await act('mod', 'install-version');

    expect(sent[0]).toMatchObject({
      action: 'install-version',
      route: 'module',
      label: 'ArgoCD',
    });
  });

  it('★ 清单与盘上不一致那条：按行上的 reinstall 重装，不带 route', async () => {
    const row = baseRowOf({
      id: 'mod',
      kind: 'module',
      titleKey: 'panels.market.sectionModules',
      pkg: '@t/mod',
      reinstall: '@t/mod@1.1.8',
      canUpdate: true,
    });
    const { act, sent } = actOf([row]);

    await act('mod', 'install-version');

    expect(sent[0]).toMatchObject({ action: 'install-version', spec: '@t/mod@1.1.8' });
    expect((sent[0] as { route?: string }).route).toBeUndefined();
  });

  it('条目没说是模块 → 不带 route（让宿主自己判）', async () => {
    const { act, sent } = actOf([moduleRowOf({})]);

    await act('mod', 'install-version');

    expect((sent[0] as { route?: string }).route).toBeUndefined();
  });
});

describe('批量升级：过程里不刷新，收尾刷一次', () => {
  it('★ 三个插件批量升级 → 只重新加载一次', async () => {
    const rows = [rowOf('a'), rowOf('b'), rowOf('c')];
    const { act, reloads } = actOf(rows);

    await act.many(['a', 'b', 'c'], 'update-plugin');

    expect(reloads).toHaveLength(1);
    expect(reloads[0]).toEqual({ force: true });
  });

  it('★ 三个都真的发出去了（不是只发第一个）', async () => {
    const rows = [rowOf('a'), rowOf('b'), rowOf('c')];
    const { act, sent } = actOf(rows);

    await act.many(['a', 'b', 'c'], 'update-plugin');

    expect(sent).toHaveLength(3);
    expect(sent.map((one) => (one as { name: string }).name)).toEqual(['a', 'b', 'c']);
  });

  it('★★ 批量里有一条失败：收尾留一张「其中 N 个没更新成功」汇总卡', async () => {
    const rows = [rowOf('a'), rowOf('b')];
    let last: { id: string; message: string; detail?: string } | null = null;
    const act = marketActOf({
      t: ((key: string) => key) as never,
      rowOf: (id) => rows.find((row) => row.id === id),
      seats: {
        ...seatsOf(),
        setFailed: (next) => {
          last = next as { id: string; message: string; detail?: string } | null;
        },
      },
      send: async (body) =>
        ((body as { name?: string }).name === 'a'
          ? { ok: false, message: 'boom' }
          : { ok: true, value: undefined }) as never,
      onChanged: () => undefined,
    });

    await act.many(['a', 'b'], 'update-plugin');

    expect(last).toMatchObject({
      id: 'a',
      message: 'panels.market.batchPartial',
      detail: 'panels.market.failed',
    });
  });

  it('批量里有一个已 journaled 的失败 → 不设 batch pending，留汇总失败卡', async () => {
    const rows = [rowOf('a'), rowOf('b')];
    let pending: import('../../market/market-rows/market-pending-rows').Pending | null | undefined;
    let failed: { message: string; detail?: string } | null = null;
    const act = marketActOf({
      t: ((key: string) => key) as never,
      rowOf: (id) => rows.find((row) => row.id === id),
      seats: {
        ...seatsOf(),
        setPending: (next) => { pending = next; },
        setFailed: (next) => { failed = next as { message: string; detail?: string } | null; },
      },
      send: async (body) =>
        ((body as { name?: string }).name === 'a'
          ? { ok: false, journaled: true, message: 'boom', detail: 'host write failed' }
          : { ok: true, value: undefined }) as never,
      onChanged: () => undefined,
    });

    await act.many(['a', 'b'], 'update-plugin');

    expect(pending).toBeNull();
    expect(failed).toMatchObject({
      message: 'panels.market.batchPartial',
      detail: 'panels.market.failed',
    });
  });

  it('批量全成功 → 一个 batch pending（结算与提示交给运行时）', async () => {
    const rows = [rowOf('a'), rowOf('b')];
    let pending: import('../../market/market-rows/market-pending-rows').Pending | null = null;
    const act = marketActOf({
      t: ((key: string) => key) as never,
      rowOf: (id) => rows.find((row) => row.id === id),
      seats: { ...seatsOf(), setPending: (next) => { pending = next; } },
      send: async () => ({ ok: true, value: undefined }) as never,
      onChanged: () => undefined,
    });

    await act.many(['a', 'b'], 'update-plugin');

    expect(pending).toMatchObject({ id: 'a', targets: ['b'], batch: 2, action: 'update-plugin' });
    expect(toastTextOf('update-plugin', 'a', ((key: string, params?: Record<string, string>) =>
      params === undefined ? key : `${key}:${params.total ?? ''}`) as never, 2)).toBe(
      'panels.market.batchUpdated:2',
    );
  });

  it('★ 单个点还是每次都刷新（批量只是一层包装）', async () => {
    const rows = [rowOf('a'), rowOf('b')];
    const { act, reloads } = actOf(rows);

    await act('a', 'update-plugin');
    await act('b', 'update-plugin');

    expect(reloads).toHaveLength(2);
  });

  it('★ 中间有一条抛了也不留在安静态（下一次单个动作照常刷新）', async () => {
    const rows = [rowOf('a'), rowOf('b'), rowOf('c')];
    const reloads: unknown[] = [];
    const act = marketActOf({
      t: ((key: string) => key) as never,
      rowOf: (id) => rows.find((row) => row.id === id),
      seats: seatsOf(),
      send: async (body) => {
        if ((body as { name?: string }).name === 'b') throw new Error('boom');
        return { ok: true, value: undefined } as never;
      },
      onChanged: (options) => reloads.push(options),
    });

    await expect(act.many(['a', 'b', 'c'], 'update-plugin')).rejects.toThrow('boom');
    await act('c', 'update-plugin');

    expect(reloads).toEqual([{ force: true }]);
  });

  it('★ 批量失败的汇总句要看得见：不能被第一张卡顶掉', async () => {
    const rows = [rowOf('a'), rowOf('b')];
    let failed: MarketFailure | null | undefined;
    const zh = ((key: string, params?: Readonly<Record<string, string>>) => {
      const text = (dictionaries.zh as Record<string, string>)[key] ?? key;
      if (params === undefined) return text;
      return Object.keys(params).reduce((out, name) => out.replaceAll(`{${name}}`, String(params[name])), text);
    }) as unknown as Translate;
    const act = marketActOf({
      t: zh,
      rowOf: (id) => rows.find((row) => row.id === id),
      seats: {
        ...seatsOf(),
        setFailed: (next) => {
          failed = next;
        },
      },
      send: async () =>
        ({
          ok: true,
          value: {
            change: {
              application: 'failed',
              stage: 'install',
              changed: false,
              target: 'a',
              errorCode: 'permission',
              errorDetail: 'EACCES: permission denied, open /x',
            },
          },
        }) as never,
      onChanged: () => undefined,
    });

    await act.many(['a', 'b'], 'update-plugin');

    expect(failed?.card).toBeUndefined();
    expect(failed?.detail).toContain('没有写入权限');
    const html = renderToStaticMarkup(
      h(MarketRowFailure, {
        t: zh,
        seat: failed == null ? null : marketFailureSeatOf({ t: zh, failure: failed }),
        onRetry: () => undefined,
      }),
    );
    expect(html).toContain('未能更新');
  });
});
