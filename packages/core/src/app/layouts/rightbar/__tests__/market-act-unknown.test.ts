import { describe, expect, it, vi } from 'vitest';
import type { WriteOutcome } from '@dsh-workbench/shared';
import { marketActOf } from '../market-state/market-act';
import type { MarketActionBegin, MarketActionRuntime } from '../market-state/market-action-runtime';
import type { MarketRow } from '../market-rows/market-row-types';
import type { Pending } from '../market-rows/market-pending-rows';
import { rowOf as baseRowOf } from './row-fixture';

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

const translate = ((key: string) => key) as never;

function seatsOf() {
  const seen = { pending: [] as Array<Pending | null>, failed: [] as unknown[] };
  return {
    seen,
    seats: {
      setPending: (next: Pending | null) => seen.pending.push(next),
      setHeld: () => undefined,
      setConfirming: () => undefined,
      setFailed: (next: unknown) => seen.failed.push(next),
      setNotice: () => undefined,
    },
  };
}

function runtimeOf() {
  const begins: Array<{ actions: readonly MarketActionBegin[]; text: string | undefined }> = [];
  const runtime: MarketActionRuntime = {
    begin(actions, text) {
      begins.push({ actions, text });
    },
    release: vi.fn(),
    reconcile: async () => undefined,
    notifyFactChanged: () => undefined,
    dispose: () => undefined,
    beginAdd: () => false,
    adoptAdd: () => false,
    settleAdd: () => undefined,
    failAdd: () => undefined,
    markAddUnresponsive: () => undefined,
    clearAdd: () => undefined,
    viewAdd: () => undefined,
    addTask: () => null,
    subscribeAdd: () => () => undefined,
  };
  return { runtime, begins };
}

function transportFailure(): WriteOutcome<unknown> {
  return { ok: false, origin: 'transport', message: 'net', detail: 'timeout', journaled: false };
}

function hostFailure(): WriteOutcome<unknown> {
  return { ok: false, origin: 'host', message: 'rejected', journaled: false };
}

function actOf(send: (body: Record<string, unknown>) => Promise<WriteOutcome<unknown>>) {
  const { seen, seats } = seatsOf();
  const { runtime, begins } = runtimeOf();
  const act = marketActOf({
    t: translate,
    rowOf: (id) => rowOf(id),
    seats,
    send,
    onChanged: () => undefined,
    runtime,
  });
  return { act, seen, begins };
}

describe('写回执丢了（transport）：不当成失败，登记后由对账收尾', () => {
  it('保留在途与锁，把这条 requestId 交给运行时；不弹失败卡', async () => {
    const { act, seen, begins } = actOf(async () => transportFailure());

    await act('a', 'update-bundle');

    const pending = seen.pending.at(-1);
    expect(pending).not.toBeNull();
    expect(pending?.requestId).toBeTypeOf('string');
    expect(seen.failed).toEqual([null]);
    expect(begins).toHaveLength(1);
    expect(begins[0]?.actions[0]?.requestId).toBe(pending?.requestId);
    expect(begins[0]?.text).toBeTypeOf('string');
  });

  it('批量：transport 的那条也登记，批量等它落定再收尾', async () => {
    const { act, seen, begins } = actOf(async () => transportFailure());

    await act.many(['a', 'b'], 'update-bundle');

    const pending = seen.pending.at(-1);
    expect(pending?.batch).toBe(2);
    expect(pending?.requestIds).toHaveLength(2);
    expect(seen.failed).toEqual([null, null]);
    expect(begins).toHaveLength(1);
    expect(begins[0]?.actions.map((one) => one.requestId)).toEqual(pending?.requestIds);
    expect(begins[0]?.text).toBeTypeOf('string');
  });
});

describe('宿主明确拒绝（host）：保持现状', () => {
  it('单个 host 失败 → 清 pending、出失败卡，不登记运行时', async () => {
    const { act, seen, begins } = actOf(async () => hostFailure());

    await act('a', 'update-bundle');

    expect(seen.pending.at(-1)).toBeNull();
    expect(seen.failed.at(-1)).not.toBeNull();
    expect(begins).toEqual([]);
  });

  it('批量里一个 host 失败 → 汇总失败卡，collect 仍登记（不让同批的未知条卡死）', async () => {
    const first = hostFailure();
    const transport = transportFailure();
    const { act, seen, begins } = actOf(async (body) =>
      (body as { unit?: string }).unit === 'a' ? transport : first,
    );

    await act.many(['a', 'b'], 'update-bundle');

    expect(seen.pending.at(-1)).toBeNull();
    expect(seen.failed.at(-1)).toMatchObject({ message: 'panels.market.batchPartial' });
    expect(begins).toHaveLength(1);
    expect(begins[0]?.actions).toHaveLength(2);
    expect(begins[0]?.text).toBeUndefined();
  });
});
