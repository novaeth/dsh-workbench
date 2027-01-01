import { describe, expect, it } from 'vitest';
import type { Translate } from '@dsh-workbench/shared';
import { dictionaries } from '@dsh-workbench/shared';
import type { MarketFailure, MarketRow } from '../../market/market-rows/market-row-types';
import { deriveMarketDisplay, emptyMarketSnapshot } from '../../market/market-rows/market-display';
import {
  marketApprovalOf,
  marketFailureSeatOf,
  marketRetryRunOf,
  marketRowSeatOf,
  marketSceneCardsOf,
} from '../../market/failure/market-failure-seat';
import { snapshotReadCardOf } from '../../market/failure/market-problem-card';
import { rowOf } from '../../market/__tests__/row-fixture';

const t: Translate = (key, params) => {
  const text = (dictionaries.zh as Record<string, string>)[key] ?? key;
  if (params === undefined) return text;
  return Object.keys(params).reduce(
    (out, name) => out.replaceAll('{' + name + '}', String(params[name])),
    text,
  );
};

function failureOf(over: Partial<MarketFailure> = {}): MarketFailure {
  return { id: 'argocd', message: '写失败', ...over };
}

function rowWithProblem(over: Partial<MarketRow> = {}): MarketRow {
  return rowOf({
    id: 'argocd',
    titleKey: 'argocd.title',
    state: 'broken',
    problem: { kind: 'startup', detail: 'Error: boom' },
    ...over,
  });
}

describe('市场审批意图只算一次', () => {
  it('★ 有待批准构建与动作才算 BuildApproval，缺一为 null', () => {
    expect(marketApprovalOf(null)).toBeNull();
    expect(marketApprovalOf(failureOf())).toBeNull();
    expect(marketApprovalOf(failureOf({ pendingBuilds: [] }))).toBeNull();
    expect(marketApprovalOf(failureOf({ pendingBuilds: ['sharp'], action: 'update' }))).toEqual({
      action: 'update',
      approvedBuilds: ['sharp'],
    });
    expect(marketApprovalOf(failureOf({ pendingBuilds: ['sharp'] }))).toBeNull();
    expect(marketApprovalOf(failureOf({ action: 'update' }))).toBeNull();
  });
});

describe('行级失败与问题卡的座位', () => {
  it('★ 没有失败也没有问题就是 none', () => {
    const row = rowOf({ id: 'argocd', titleKey: 'argocd.title', state: 'installed' });
    expect(marketRowSeatOf({ t, row, failure: null })).toEqual({ kind: 'none' });
  });

  it('★ failure 仍压过 problem，并带出审批意图与失败卡模型', () => {
    const row = rowWithProblem();
    const failure = failureOf({ pendingBuilds: ['sharp'], action: 'update', retry: 'update' });
    const seat = marketRowSeatOf({ t, row, failure, rechecking: true });

    expect(seat.kind).toBe('failure');
    if (seat.kind !== 'failure') return;
    expect(seat.approval).toEqual({ action: 'update', approvedBuilds: ['sharp'] });
    expect(seat.retry).toEqual({ kind: 'action', action: 'update' });
    expect(seat.rechecking).toBe(true);
    expect(seat.model.title).toBe(t('panels.market.failure.operation'));
  });

  it('★ 没有 failure 时按行问题给出问题模型与动作：drift 重装、启动失败重查', () => {
    const drift = rowOf({
      id: 'argocd',
      titleKey: 'argocd.title',
      state: 'broken',
      problem: { kind: 'drift', declared: '2.0.0', installed: '1.0.0' },
    });
    const driftSeat = marketRowSeatOf({ t, row: drift, failure: null });
    expect(driftSeat.kind).toBe('problem');
    if (driftSeat.kind === 'problem') {
      expect(driftSeat.action).toBe('install-version');
      expect(driftSeat.retry).toEqual({ kind: 'action', action: 'install-version' });
      expect(driftSeat.model.title).toBe(t('panels.market.problem.driftTitle'));
    }

    const startupSeat = marketRowSeatOf({ t, row: rowWithProblem(), failure: null });
    expect(startupSeat.kind).toBe('problem');
    if (startupSeat.kind === 'problem') {
      expect(startupSeat.action).toBeUndefined();
      expect(startupSeat.retry).toEqual({ kind: 'recheck' });
      expect(startupSeat.model.fact).toBe(t('env.unit.failedHint'));
    }
  });

  it('★ 重试目标优先 onRetry，其次 retry 动作，最后重查', () => {
    let retried = 0;
    const row = rowOf({ id: 'argocd', titleKey: 'argocd.title', state: 'installed' });
    const withCallback = failureOf({ onRetry: () => (retried += 1), retry: 'update' });
    const callbackSeat = marketRowSeatOf({ t, row, failure: withCallback });
    if (callbackSeat.kind === 'failure') {
      expect(callbackSeat.retry.kind).toBe('on-retry');
      marketRetryRunOf(callbackSeat.retry, { onRecheck: () => undefined })();
      expect(retried).toBe(1);
    }
    const actionSeat = marketFailureSeatOf({ t, failure: failureOf({ retry: 'update-plugin' }) });
    expect(actionSeat.retry).toEqual({ kind: 'action', action: 'update-plugin' });
    const plainSeat = marketFailureSeatOf({ t, failure: failureOf() });
    expect(plainSeat.retry).toEqual({ kind: 'recheck' });

    const calls: string[] = [];
    marketRetryRunOf({ kind: 'action', action: 'uninstall' }, {
      onAct: (action) => calls.push(action),
      onRecheck: () => calls.push('recheck'),
    })();
    marketRetryRunOf({ kind: 'recheck' }, { onRecheck: () => calls.push('recheck') })();
    expect(calls).toEqual(['uninstall', 'recheck']);
  });

  it('★ 自更新失败的卡由失败卡位合成，带重试在前与输出标签', () => {
    const seat = marketFailureSeatOf({
      t,
      failure: failureOf({ id: 'workbench:self', code: 'write-failed', message: '换版没成' }),
    });

    expect(seat.model.title).toBe(t('panels.market.selfUpdateFailed'));
    expect(seat.model.output).toBe('换版没成');
    expect(seat.extras).toMatchObject({ actionFirst: true, actionLabel: t('panels.market.retry') });
  });

  it('★ 自带 card 的失败卡不丢审批意图与自带模型', () => {
    const card = { title: '自带卡', fact: '', command: '', output: '', exitCode: null, fixLabel: '', fix: '' };
    const seat = marketFailureSeatOf({
      t,
      failure: failureOf({ card, pendingBuilds: ['sharp'], action: 'update-bundle' }),
    });

    expect(seat.model).toBe(card);
    expect(seat.extras).toBe(card);
    expect(seat.approval).toEqual({ action: 'update-bundle', approvedBuilds: ['sharp'] });
  });
});

describe('场景级卡选择：self / list / plugins / capability', () => {
  const card = snapshotReadCardOf(t, {
    reason: 'network',
    busy: false,
    error: { code: 'network', message: 'Failed to fetch' },
  });
  const self = rowOf({
    id: 'workbench:self',
    titleKey: 'panels.market.selfRow',
    kind: 'workbench',
    state: 'installed',
  });

  it('★ 没有行失败时把 snapshot 卡合成到 self 行，重查状态跟 snapshotRetrying 走', () => {
    const failed = failureOf({ id: 'argocd' });
    const cards = marketSceneCardsOf({
      t,
      display: undefined,
      failed,
      self,
      noticeCard: card,
      onSnapshotRetry: () => undefined,
      snapshotRetrying: true,
      rechecking: false,
    });

    expect(cards.selfFailure).toMatchObject({ id: 'workbench:self', card });
    expect(cards.selfRechecking).toBe(true);
    expect(cards.selfCard).toEqual({ kind: 'none' });
    expect(cards.list).toEqual({ kind: 'none' });
    expect(cards.plugins).toEqual({ kind: 'none' });
    expect(cards.capability).toEqual({ kind: 'none' });
  });

  it('★ 已有本行失败时不再合成 self 卡', () => {
    const own = failureOf({ id: 'workbench:self', message: '本行失败' });
    const cards = marketSceneCardsOf({
      t,
      display: undefined,
      failed: own,
      self,
      noticeCard: card,
      onSnapshotRetry: () => undefined,
      snapshotRetrying: true,
      rechecking: false,
    });

    expect(cards.selfFailure).toBeNull();
    expect(cards.selfRechecking).toBe(false);
  });

  it('★ 没有 self 行时 snapshot 卡退回独立卡位，重试是 snapshot 重试', () => {
    let retried = 0;
    const cards = marketSceneCardsOf({
      t,
      display: undefined,
      failed: null,
      self: undefined,
      noticeCard: card,
      onSnapshotRetry: () => (retried += 1),
      snapshotRetrying: true,
      rechecking: false,
    });

    expect(cards.selfFailure).toBeNull();
    expect(cards.selfCard.kind).toBe('card');
    if (cards.selfCard.kind !== 'card') return;
    expect(cards.selfCard.rechecking).toBe(true);
    marketRetryRunOf(cards.selfCard.retry, { onRecheck: () => undefined })();
    expect(retried).toBe(1);
  });

  it('★ list / plugins / capability 问题卡都从 display.problems 取并走重查', () => {
    const display = deriveMarketDisplay({ snapshot: emptyMarketSnapshot(), facts: { clientSessionStartedAt: 0 }, rows: [], readState: {
      problems: {
        manifests: { kind: 'manifests', detail: 'EACCES: /x/installed.json' },
        plugins: { kind: 'plugins', detail: 'EACCES: /x/plugins.json' },
        capability: { kind: 'capability', detail: 'boom' },
      },
    } });
    const cards = marketSceneCardsOf({
      t,
      display,
      failed: null,
      self: undefined,
      noticeCard: undefined,
      onSnapshotRetry: undefined,
      snapshotRetrying: false,
      rechecking: true,
    });

    for (const slot of [cards.list, cards.plugins, cards.capability]) {
      expect(slot.kind).toBe('card');
      if (slot.kind === 'card') {
        expect(slot.retry).toEqual({ kind: 'recheck' });
        expect(slot.rechecking).toBe(true);
      }
    }
    if (cards.list.kind === 'card') expect(cards.list.model.title).toBe(t('panels.market.problem.listTitle'));
    if (cards.plugins.kind === 'card') {
      expect(cards.plugins.model.title).toBe(t('panels.market.problem.pluginsTitle'));
    }
    if (cards.capability.kind === 'card') {
      expect(cards.capability.model.title).toBe(t('panels.market.problem.capabilityTitle'));
    }
  });
});
