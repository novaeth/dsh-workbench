import { describe, expect, it } from 'vitest';
import type { Translate, WriteOutcome } from '@dsh-workbench/shared';
import { unitTitleKey } from '@dsh-workbench/shared';
import type { MarketRow } from '../../market/market-rows/market-row-types';
import type { MarketRowSeed } from '../../market/market-rows/market-row-finalize';
import { marketActOf } from '../../market/market-state/market-act';
import { marketRowTitle } from '../../market/market-rows/market-rows';
import { pendingRowOf, type HeldRow, type Pending } from '../../market/market-rows/market-pending-rows';
import { rowOf } from '../../market/__tests__/row-fixture';

const t = ((key: string) => key) as unknown as Translate;

const row = (id: string, over: Partial<MarketRowSeed> = {}): MarketRow =>
  rowOf({
    id,
    titleKey: `${id}.mine`,
    state: 'outdated',
    canUpdate: true,
    canUninstall: true,
    pkg: `@p/${id}`,
    version: { installed: '0.8.0', latest: '0.9.0' },
    ...over,
  });

function seatsOf() {
  const seen = {
    pending: [] as Array<Pending | null>,
    held: [] as Array<HeldRow | undefined>,
    failed: [] as Array<{ id: string; message: string } | null>,
    notice: [] as Array<string | null>,
  };
  return {
    seen,
    seats: {
      setPending: (next: Pending | null) => seen.pending.push(next),
      setHeld: (next: HeldRow | undefined) => seen.held.push(next),
      setConfirming: () => undefined,
      setFailed: (next: { id: string; message: string } | null) => seen.failed.push(next),
      setNotice: (next: string | null) => seen.notice.push(next),
    },
  };
}

const landed = (application: string): WriteOutcome<unknown> => ({
  ok: true,
  value: { change: { application, stage: 'install', changed: true, target: 'x' } },
});

describe('update-bundle 回退到模块路径', () => {
  it('★ 回执只有 action+module 时不算失败，并且照常挂 Pending（落地后才有 toast）', async () => {
    const { seen, seats } = seatsOf();
    const act = marketActOf({
      t,
      rowOf: () => row('hello'),
      seats,
      send: async () => ({ ok: true, value: { action: 'update', module: { unit: 'hello' } } }) as never,
      onChanged: () => undefined,
    });

    await act('hello', 'update-bundle');

    expect(seen.failed.filter((one) => one !== null)).toEqual([]);
    expect(seen.pending.at(-1)).toMatchObject({ id: 'hello', action: 'update-bundle' });
  });
});

describe('工作台自己那一行的更新：只走三拍，不额外加话', () => {
  it('★ 更新成功（restart-required）→ 面板不多说一句；那一行**一直挂到真换上**（不许闪回「更新」）', async () => {
    const { seen, seats } = seatsOf();
    const act = marketActOf({
      t,
      rowOf: () => row('workbench'),
      seats,
      send: async () => landed('restart-required'),
      onChanged: () => undefined,
    });

    await act('workbench', 'update-workbench');

    expect(seen.notice.filter((n) => n !== null)).toEqual([]);
    const last = seen.pending.at(-1);
    expect(last?.until).toBe('0.9.0');
    expect(last?.action).toBe('update-workbench');
    expect(last?.toastKey).toBe('panels.market.toastWorkbenchUpdated');
  });

  const followUpRow = (hard: boolean): MarketRow => row('workbench', {
    kind: 'workbench',
    state: 'pending-followup',
    followUp: { id: 'data-root-migration', kind: 'data-migration', hard },
  });

  it('★ 迁移成功 → 不挂 pending，给一条完成提示', async () => {
    const { seen, seats } = seatsOf();
    const sent: Array<Record<string, unknown>> = [];
    const act = marketActOf({
      t,
      rowOf: () => followUpRow(false),
      seats,
      send: async (body) => {
        sent.push(body);
        return { ok: true, value: { added: 2, files: 0 } };
      },
      onChanged: () => undefined,
    });

    await act('workbench', 'migrate-workbench');

    expect(sent[0]).toMatchObject({ action: 'migrate-workbench', name: '@p/workbench', verb: 'migrate-workbench' });
    expect(typeof sent[0]?.requestId).toBe('string');
    expect(seen.pending.at(-1)).toBeNull();
    expect(seen.notice.at(-1)).toBe('panels.market.migrateDone');
  });

  it('★ 迁移结果里读不到项目数 → 提示里不写数字', async () => {
    const { seen, seats } = seatsOf();
    const act = marketActOf({
      t,
      rowOf: () => followUpRow(false),
      seats,
      send: async () => ({ ok: true, value: { files: 3 } }),
      onChanged: () => undefined,
    });

    await act('workbench', 'migrate-workbench');

    expect(seen.notice.at(-1)).toBe('panels.market.migrateDoneNoCount');
  });

  it('★ 非硬性的待办可以不再提醒 → 发的是 follow-up id，并给一条"旧数据还在"的提示', async () => {
    const { seen, seats } = seatsOf();
    const sent: Array<Record<string, unknown>> = [];
    const act = marketActOf({
      t,
      rowOf: () => followUpRow(false),
      seats,
      send: async (body) => {
        sent.push(body);
        return { ok: true, value: {} };
      },
      onChanged: () => undefined,
    });

    await act('workbench', 'dismiss-followup');

    expect(sent[0]).toMatchObject({ action: 'dismiss-followup', id: 'data-root-migration', verb: 'dismiss-followup' });
    expect(typeof sent[0]?.requestId).toBe('string');
    expect(seen.pending.at(-1)).toBeNull();
    expect(seen.notice.at(-1)).toBe('panels.market.dismissed');
  });

  it('★ 模块行的 restart-required 不挂（它当场就落在盘上了）', async () => {
    const { seen, seats } = seatsOf();
    const act = marketActOf({
      t,
      rowOf: () => row('hello'),
      seats,
      send: async () => landed('restart-required'),
      onChanged: () => undefined,
    });

    await act('hello', 'update');

    expect(seen.pending.at(-1)).toBeNull();
  });

  it('★ 模块行更新跑完（applied）→ 那一行还挂着，等版本读数追上来才解锁', async () => {
    const { seen, seats } = seatsOf();
    const act = marketActOf({
      t,
      rowOf: () => row('hello'),
      seats,
      send: async () => landed('applied'),
      onChanged: () => undefined,
    });

    await act('hello', 'update');

    const last = seen.pending.at(-1);
    expect(last?.action).toBe('update');
    expect(last?.readBack).toBe(true);
    expect(last?.until).toBeUndefined();
    expect(seen.held.at(-1)).toBeUndefined();
  });

  it('版本那一跳点上那一刻没有装着的版本（没得对账）→ 不长挂，当场解锁', async () => {
    const { seen, seats } = seatsOf();
    const act = marketActOf({
      t,
      rowOf: () => row('hello', { version: undefined }),
      seats,
      send: async () => landed('applied'),
      onChanged: () => undefined,
    });

    await act('hello', 'update-bundle');

    expect(seen.pending.at(-1)).toBeNull();
  });

  it('★ 跑完盘上还是点下去那一版 → 当场给红字，不再让人等 15 秒再冒出「更新」', async () => {
    const { seen, seats } = seatsOf();
    const act = marketActOf({
      t,
      rowOf: () => row('hello'),
      seats,
      send: async () => ({
        ok: true,
        value: {
          change: { application: 'failed', stage: 'install', changed: false, target: 'x', errorCode: 'no-change' },
          module: { kind: 'module', pkg: '@p/hello', version: '0.8.0' },
        },
      }),
      onChanged: () => undefined,
    });

    await act('hello', 'update-bundle');

    expect(seen.pending.at(-1)).toBeNull();
    expect(seen.failed.at(-1)).toEqual({ id: 'hello', message: 'panels.market.updateNoChange' });
  });

  it('★ dsh 不肯卸掉正在用的旧版 → 不许说成「版本没变」，要把终端命令一起给出来', async () => {
    const { seen, seats } = seatsOf();
    const command = "dsh plugin --profile workbench add '@p/hello@0.9.0'";
    const act = marketActOf({
      t,
      rowOf: () => row('hello'),
      seats,
      send: async () => ({
        ok: true,
        value: {
          change: { application: 'failed', stage: 'remove', changed: false, target: 'x', errorCode: 'stop-profile' },
          module: { kind: 'module', pkg: '@p/hello', version: '0.8.0' },
          remedy: { command },
        },
      }),
      onChanged: () => undefined,
    });

    await act('hello', 'update-bundle');

    expect(seen.pending.at(-1)).toBeNull();
    expect(seen.failed.at(-1)).toMatchObject({
      id: 'hello',
      message: 'panels.market.failed',
      card: {
        title: 'panels.market.updateStuck.title',
        fact: 'panels.market.add.failureStopProfile',
        fix: command,
        fixLabel: 'panels.market.failure.copyFix',
        copiedHint: 'panels.market.updateStuck.copiedHint',
      },
    });
  });

  it('★ 新版装丢了、旧版回滚成功 → 红字说清「已装回」，而不是假装更新成功', async () => {
    const { seen, seats } = seatsOf();
    const act = marketActOf({
      t,
      rowOf: () => row('hello'),
      seats,
      send: async () => ({
        ok: true,
        value: {
          change: { application: 'applied', stage: 'install', changed: true, target: 'x' },
          module: { kind: 'module', pkg: '@p/hello', version: '0.8.0' },
          restored: '0.8.0',
        },
      }),
      onChanged: () => undefined,
    });

    await act('hello', 'update-bundle');

    expect(seen.failed.at(-1)?.message).toBe('panels.market.updateRestored');
  });

  it('★ 命令那一跳没有 change 回包，也要留在「正在更新」里等能力表（不许写完就解锁）', async () => {
    const { seen, seats } = seatsOf();
    const act = marketActOf({
      t,
      rowOf: () => row('hello'),
      seats,
      send: async () => ({
        ok: true,
        value: { action: 'update', module: { unit: 'hello', titleKey: 'hello.mine', plugins: [], libs: [], capability: { unit: 'hello', status: 'ok', required: [], missing: [], detail: '' } } },
      }),
      onChanged: () => undefined,
    });

    await act('hello', 'update');

    const last = seen.pending.at(-1);
    expect(last?.action).toBe('update');
    expect(last?.readBack).toBe(true);
  });

  it('★ 名字跟着快照一起冻住：模块"先卸再装"那一段它的字典会被撤走，只剩 key 就露馅', async () => {
    const named = ((key: string) => (key === 'hello.mine' ? '你好模块' : key)) as unknown as Translate;
    const { seen, seats } = seatsOf();
    const act = marketActOf({
      t: named,
      rowOf: () => row('hello'),
      seats,
      send: async () => landed('applied'),
      onChanged: () => undefined,
    });

    await act('hello', 'update');

    const last = seen.pending.at(-1);
    expect(last?.label).toBe('你好模块');
    expect(last?.row?.label).toBe('你好模块');
    expect(last?.row?.titleKey).toBe('hello.mine');
  });

  it('★ 写失败：不留快照（不当场压住"重启后生效"那类话），并把红字给出去', async () => {
    const { seen, seats } = seatsOf();
    const act = marketActOf({
      t,
      rowOf: () => row('workbench'),
      seats,
      send: async () => ({ ok: false, message: '炸了' }),
      onChanged: () => undefined,
    });

    await act('workbench', 'update-workbench');

    expect(seen.held.at(-1)).toBeUndefined();
    expect(seen.failed.at(-1)).toEqual({
      id: 'workbench',
      action: 'update-workbench',
      retry: 'update-workbench',
      message: 'panels.market.failed',
    });
  });

  it('★ 宿主已 journaled 的失败不塞本地卡，交给 display 的失败行', async () => {
    const { seen, seats } = seatsOf();
    const act = marketActOf({
      t,
      rowOf: () => row('workbench'),
      seats,
      send: async () => ({
        ok: false,
        message: '炸了',
        origin: 'host',
        journaled: true,
        requestId: 'req-1',
      }),
      onChanged: () => undefined,
    });

    await act('workbench', 'update-workbench');

    expect(seen.failed.at(-1)).toBeNull();
  });

  it('★ 已 journaled 的 build-blocked 仍保留本地批准卡；批准不写 journal', async () => {
    const { seen, seats } = seatsOf();
    const act = marketActOf({
      t,
      rowOf: () => row('workbench'),
      seats,
      send: async () => ({
        ok: false,
        message: '等待批准',
        origin: 'host',
        journaled: true,
        requestId: 'req-build',
        pendingBuilds: ['esbuild'],
      }),
      onChanged: () => undefined,
    });

    await act('workbench', 'update-workbench');

    expect(seen.failed.at(-1)).toMatchObject({
      id: 'workbench',
      requestId: 'req-build',
      pendingBuilds: ['esbuild'],
    });
  });
});

describe('卸载：写回不算完，读数里没它了才解锁', () => {
  const reply = (value: Record<string, unknown>): WriteOutcome<unknown> => ({ ok: true, value });

  const pendingOf = async (
    action: 'remove-bundle' | 'uninstall' | 'uninstall-plugin',
    value: Record<string, unknown>,
  ): Promise<Pending | null | undefined> => {
    const { seen, seats } = seatsOf();
    const act = marketActOf({
      t,
      rowOf: () => row('hello'),
      seats,
      send: async () => reply(value),
      onChanged: () => undefined,
    });

    await act('hello', action);

    return seen.pending.at(-1);
  };

  it('★ remove-bundle（回包带 change）→ 留在「正在卸载」里等名单', async () => {
    const last = await pendingOf('remove-bundle', {
      action: 'remove-bundle',
      change: { application: 'applied', stage: 'install', changed: true, target: 'x' },
      keptFor: [],
    });

    expect(last?.action).toBe('remove-bundle');
    expect(last?.readBack).toBe(true);
    expect(last?.until).toBeUndefined();
  });

  it('★ uninstall（旧那跳可能没有 change 回包）→ 同样留到读数', async () => {
    const last = await pendingOf('uninstall', { action: 'uninstall', module: { unit: 'hello' }, keptFor: [] });

    expect(last?.action).toBe('uninstall');
    expect(last?.readBack).toBe(true);
  });

  it('★ uninstall-plugin（回包没有 change）→ 同样留到读数', async () => {
    const last = await pendingOf('uninstall-plugin', { action: 'uninstall-plugin', removed: true });

    expect(last?.action).toBe('uninstall-plugin');
    expect(last?.readBack).toBe(true);
  });
});

describe('卸载：名字在点下去那一刻就快照下来', () => {
  it('★ Pending 里带着那一刻的名字；包删掉、词表撤了之后，那一行还叫它', async () => {
    const titleOf = (key: string): string => (key === unitTitleKey('delivery') ? '交付流水线' : key);
    const { seen, seats } = seatsOf();
    const act = marketActOf({
      t: titleOf as unknown as Translate,
      rowOf: () => row('delivery', {
        titleKey: unitTitleKey('delivery'),
        state: 'installed',
        canUpdate: false,
        version: { installed: '0.9.0' },
      }),
      seats,
      send: async () => ({ ok: true, value: {} }),
      onChanged: () => undefined,
    });

    await act('delivery', 'remove-bundle');

    const pending = seen.pending.find((one) => one !== null) ?? null;
    expect(pending).toMatchObject({
      id: 'delivery',
      action: 'remove-bundle',
      titleKey: unitTitleKey('delivery'),
      label: '交付流水线',
      pkg: '@p/delivery',
      version: '0.9.0',
    });

    const shown = pendingRowOf({ pending, removing: 'delivery', rows: [], names: new Map() });
    expect(shown === undefined ? '' : marketRowTitle(shown, () => '###')).toBe('交付流水线');
  });
});
