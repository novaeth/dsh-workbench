import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { MarketState } from '../market-rows/market-row-types';
import { MARKET_DOT, MARKET_STATE_KEY, marketDotOf, marketSwitchLocked } from '../market-rows/market-rows';
import { toneOfDot } from '../market-rows/market-level';

const ALL_STATES: Readonly<Record<MarketState, true>> = {
  checking: true,
  installed: true,
  inactive: true,
  unusable: true,
  broken: true,
  unsupported: true,
  outdated: true,
  'needs-update': true,
  'older-on-disk': true,
  'pending-restart': true,
  'pending-followup': true,
  missing: true,
  unchecked: true,
  unknown: true,
  blocked: true,
};

describe('marketRows：状态点', () => {
  it('★ 标签色只由行点那一档决定', () => {
    expect(toneOfDot('done')).toBe('success');
    expect(toneOfDot('warning')).toBe('warning');
    expect(toneOfDot('error')).toBe('danger');
    expect(toneOfDot('idle')).toBe('neutral');
    expect(toneOfDot('ongoing')).toBe('neutral');
  });

  it('★ 有新版仍是绿点（能用），等重启才是黄点——未装不许是黄的', () => {
    expect(MARKET_DOT.outdated).toBe('done');
    expect(MARKET_DOT['pending-followup']).toBe('warning');
    expect(MARKET_DOT.missing).not.toBe('warning');
  });

  it('★ 装好了却缺依赖 ⇒ 红点（跑不起来），目录里没装的仍是灰点', () => {
    const depsMissing = { id: 'four', state: 'missing', version: { installed: '0.1.0' } } as never;
    const notInstalled = { id: 'five', state: 'missing' } as never;

    expect(marketDotOf(depsMissing)).toBe('error');
    expect(marketDotOf(notInstalled)).toBe('idle');
  });

  it('★ 缺状态但盘上有已装版本：红点与锁定开关是同一条例外，不许只改一处', () => {
    const installedOnDisk = { id: 'six', state: 'missing', version: { installed: '0.1.0' }, actions: [] } as never;
    const absent = { id: 'seven', state: 'missing', actions: [] } as never;

    expect(marketDotOf(installedOnDisk)).toBe('error');
    expect(marketSwitchLocked(installedOnDisk)).toBe(true);
    expect(marketDotOf(absent)).toBe('idle');
    expect(marketSwitchLocked(absent)).toBe(false);
  });

  it('已装是绿点、检测中会动、不知道是灰的', () => {
    expect(MARKET_DOT.installed).toBe('done');
    expect(MARKET_DOT.checking).toBe('ongoing');
    expect(MARKET_DOT.unchecked).toBe('idle');
    expect(MARKET_DOT.unknown).toBe('idle');
  });

  it('★ 装了但还没生效 → 黄点（不是绿点「已安装」，也不是红点：重启一下就好）', () => {
    expect(MARKET_DOT.inactive).toBe('warning');
    expect(MARKET_STATE_KEY.inactive).toBe('panels.market.notActive');
  });

  it('★ 一切"装上了但用不上"的情形都给红点，且都有自己那句文案（不许拿「已安装」糊过去）', () => {
    expect(MARKET_DOT.unusable).toBe('error');
    expect(MARKET_STATE_KEY.unusable).toBe('panels.market.notUsable');
    expect(MARKET_DOT.broken).toBe('error');
    expect(MARKET_STATE_KEY.broken).toBe('panels.market.broken');
    expect(MARKET_STATE_KEY.unusable).not.toBe(MARKET_STATE_KEY.installed);
    expect(MARKET_STATE_KEY.broken).not.toBe(MARKET_STATE_KEY.installed);
  });

  it('★ 盘上比正在运行的旧（需要更新）→ 黄点 + 自己那句文案，不叫「重启后生效」', () => {
    expect(MARKET_DOT['older-on-disk']).toBe('warning');
    expect(MARKET_STATE_KEY['older-on-disk']).toBe('panels.market.olderOnDisk');
    expect(MARKET_STATE_KEY['older-on-disk']).not.toBe(MARKET_STATE_KEY['pending-restart']);
  });

  it('★ 盘上换了、进程里还没换（重启后生效）→ 黄点 + 自己那句文案，不许糊成「已安装」', () => {
    expect(MARKET_DOT['pending-restart']).toBe('warning');
    expect(MARKET_STATE_KEY['pending-restart']).toBe('panels.market.pendingRestart');
    expect(MARKET_STATE_KEY['pending-restart']).not.toBe(MARKET_STATE_KEY.installed);
  });

  it('★ 状态那一行只为"绿的已安装"让位：别的状态（含「重启后生效」）都得把点和话摆出来', () => {
    const section = readFileSync(new URL('../market-sections/market-section.tsx', import.meta.url), 'utf8');
    const status = readFileSync(new URL('../market-sections/market-line-status.tsx', import.meta.url), 'utf8');

    expect(section).toContain("row.state === 'installed'");
    expect(status).toContain('if (quiet || busy || holdRemoved) return null;');
    expect(section).toContain('<MarketLineStatus');
    expect(MARKET_STATE_KEY['pending-restart']).not.toBe(MARKET_STATE_KEY.installed);
  });

  it('每个状态都有点、也都有文案（文案既显示在行里，又进 title/aria —— 颜色不是唯一通道）', () => {
    for (const state of Object.keys(ALL_STATES) as MarketState[]) {
      expect(MARKET_DOT[state]).toBeTruthy();
      expect(MARKET_STATE_KEY[state]).toMatch(/^panels\.market\./);
    }
  });
});
