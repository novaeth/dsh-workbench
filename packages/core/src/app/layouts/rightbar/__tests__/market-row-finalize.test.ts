import { describe, expect, it } from 'vitest';
import { rowOf } from './row-fixture';
import {
  checkingRow,
  finalizeRow,
  labeledRow,
  removedRow,
  restartRequiredRow,
  unconfirmedRow,
} from '../market-rows/market-row-finalize';

const SOURCE_ROW = rowOf({
  id: 'argocd',
  titleKey: 'argocd.title',
  state: 'unknown',
  canUpdate: true,
  canUninstall: true,
  moduleUpdate: { installed: '1.0.0', latest: '1.1.0', pkg: '@p/argocd' },
});

describe('市场行变换只消费 finalizeRow 产出的行', () => {
  it('★ checkingRow 把未知行重算成 checking，并让种子跟着变换链继续走', () => {
    const checking = checkingRow(SOURCE_ROW);

    expect(checking).toMatchObject({
      state: 'checking',
      stateKey: 'panels.market.checking',
      hint: undefined,
      note: undefined,
    });

    const removed = removedRow(checking);
    expect(removed).toMatchObject({ state: 'missing', stateKey: 'panels.market.removed' });
    expect(removed.signals).toContain('removed');
  });

  it('★ 不是未知行时 checkingRow 原样返回同一行', () => {
    const installed = rowOf({ id: 'argocd', titleKey: 'argocd.title', state: 'installed' });

    expect(checkingRow(installed)).toBe(installed);
  });

  it('★ restartRequiredRow 收掉更新、保持可卸载与依赖列表清空', () => {
    const row = rowOf({
      id: 'argocd',
      titleKey: 'argocd.title',
      state: 'outdated',
      canUpdate: true,
      canUninstall: true,
      dependencyIds: ['lib:sharp'],
      reinstall: 'spec',
      moduleUpdate: { installed: '1.0.0', latest: '1.1.0', pkg: '@p/argocd' },
    });

    const next = restartRequiredRow(row);

    expect(next).toMatchObject({
      state: 'inactive',
      level: 'attention',
      stateKey: 'panels.market.notActive',
      actions: ['uninstall'],
      dependencyIds: [],
    });
    expect(next.signals).not.toContain('has-new');
    expect(next.reinstall).toBeUndefined();
    expect(next.moduleUpdate).toBeUndefined();
  });

  it('★ removedRow 与 unconfirmedRow 各自只改该改的字段', () => {
    const row = rowOf({
      id: 'argocd',
      titleKey: 'argocd.title',
      state: 'unknown',
      stateKey: 'panels.market.checking',
      level: 'attention',
      note: { key: 'panels.market.needEnv', params: {} },
    });

    const removed = removedRow(row);
    expect(removed).toMatchObject({ state: 'missing', stateKey: 'panels.market.removed' });
    expect(removed.level).toBeUndefined();
    expect(removed.signals).toContain('removed');

    const unconfirmed = unconfirmedRow(row);
    expect(unconfirmed).toMatchObject({ state: 'unknown' });
    expect(unconfirmed.stateKey).toBeUndefined();
    expect(unconfirmed.note).toBeUndefined();
    expect(unconfirmed.level).toBeUndefined();
    expect(unconfirmed.signals).toContain('retry');
  });

  it('★ 变换链上的行继续保有种子', () => {
    const next = unconfirmedRow(restartRequiredRow(SOURCE_ROW));

    expect(next).toMatchObject({ state: 'unknown' });
    expect(next.signals).toContain('retry');
  });

  it('★ 补行标题后仍保有种子，后续变换不抛错', () => {
    const labeled = labeledRow(SOURCE_ROW, 'argocd');

    expect(labeled.label).toBe('argocd');
    expect(labeled.actions).toEqual(SOURCE_ROW.actions);
    expect(unconfirmedRow(labeled)).toMatchObject({ state: 'unknown' });
  });

  it('未给的能力位按不能做兜底，构造点只写真正给的位', () => {
    const bare = finalizeRow({ id: 'argocd', titleKey: 'argocd.title', state: 'installed' });
    expect(bare.actions).toEqual([]);
    expect(bare.signals).not.toContain('fixable');
    expect(bare.signals).not.toContain('handoff-only');
    expect(bare.signals).not.toContain('unusable');

    const partial = finalizeRow({
      id: 'argocd',
      titleKey: 'argocd.title',
      state: 'installed',
      canUninstall: true,
      askAgent: true,
    });
    expect(partial.actions).toEqual(['ask-agent', 'uninstall']);

    const handoff = finalizeRow({
      id: 'argocd',
      titleKey: 'argocd.title',
      state: 'installed',
      stateKey: 'panels.market.notLoaded',
      canUninstall: true,
      askAgent: true,
    });
    expect(handoff.actions).toEqual(['ask-agent']);
    expect(handoff.signals).toContain('handoff-only');
  });

  it('★ 外来或克隆行缺种子时是编程错误，不静默反推', () => {
    const clone = { ...SOURCE_ROW };
    const foreign = {
      ...SOURCE_ROW,
      actions: [...SOURCE_ROW.actions],
      signals: [...SOURCE_ROW.signals],
    };

    for (const row of [clone, foreign]) {
      expect(() => checkingRow(row)).toThrow();
      expect(() => restartRequiredRow(row)).toThrow();
      expect(() => removedRow(row)).toThrow();
      expect(() => unconfirmedRow(row)).toThrow();
    }
  });
});
