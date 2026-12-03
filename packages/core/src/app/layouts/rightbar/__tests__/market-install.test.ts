import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import {
  marketInstallState,
  clearMarketApplied,
  clearedAppliedOf,
  publishMarketApplied,
  publishMarketInstalling,
  resetMarketInstall,
  subscribeMarketInstall,
} from '../market-install';
afterEach(() => {
  resetMarketInstall();
});

describe('「市场正在装 / 刚装上、等热换落地」这条事实', () => {
  it('装的过程算 installing；两个发布方互不覆盖', () => {
    publishMarketInstalling('add-module', true);
    expect(marketInstallState().installing).toBe(true);

    publishMarketInstalling('discover', true);
    publishMarketInstalling('add-module', false);
    expect(marketInstallState().installing).toBe(true);

    publishMarketInstalling('discover', false);
    expect(marketInstallState().installing).toBe(false);
  });

  it('applied 不再按时间撤，只有 reset 才清', () => {
    publishMarketApplied(['hello']);

    expect([...marketInstallState().applied]).toEqual(['hello']);
    expect(marketInstallState().installing).toBe(false);

    resetMarketInstall();
    expect([...marketInstallState().applied]).toEqual([]);
  });

  it('★ 落地确认后才清掉 applied（不是模块版本读数）', () => {
    publishMarketApplied(['hello']);
    clearMarketApplied(['hello']);
    expect([...marketInstallState().applied]).toEqual([]);
    const hold = readFileSync(new URL('../market-settle-hold.ts', import.meta.url), 'utf8');
    const view = readFileSync(new URL('../MarketView.tsx', import.meta.url), 'utf8');
    const install = readFileSync(new URL('../market-install.ts', import.meta.url), 'utf8');
    expect(hold).toContain('clearMarketApplied([id]);');
    expect(view).toContain('useClearMarketAppliedFrom(installedList, installed ?? [], listedIds, effective);');
    expect(install).toContain('listed.has(one.unit) || capabilities?.[one.unit] !== undefined');
  });

  it('★ hello 这种无 needs、已列出、无 capability 的单元也能被清', () => {
    expect(clearedAppliedOf(new Set(['hello']), new Set(['hello']))).toEqual(['hello']);
    expect(clearedAppliedOf(new Set(['hello']), new Set())).toEqual([]);
  });

  it('★ 同一单元再发一遍不重复，也不按时间撤', () => {
    publishMarketApplied(['hello']);
    publishMarketApplied(['hello']);

    expect([...marketInstallState().applied]).toEqual(['hello']);
  });

  it('★ 发布方没了不清 applied，reset 才清', () => {
    publishMarketInstalling('add-module', true);
    publishMarketApplied(['hello']);

    expect(marketInstallState().installing).toBe(true);
    expect([...marketInstallState().applied]).toEqual(['hello']);
  });

  it('内容没变不通知；变了才通知', () => {
    let hits = 0;
    const off = subscribeMarketInstall(() => (hits += 1));

    publishMarketInstalling('add-module', true);
    publishMarketInstalling('add-module', true);
    expect(hits).toBe(1);

    publishMarketApplied(['hello']);
    expect(hits).toBe(2);
    publishMarketApplied(['hello']);
    expect(hits).toBe(2);

    publishMarketInstalling('add-module', false);
    expect(hits).toBe(3);
    publishMarketApplied(['other']);
    expect(hits).toBe(4);
    publishMarketApplied(['other']);
    expect(hits).toBe(4);

    off();
    publishMarketInstalling('add-module', true);
    expect(hits).toBe(4);
  });
});
