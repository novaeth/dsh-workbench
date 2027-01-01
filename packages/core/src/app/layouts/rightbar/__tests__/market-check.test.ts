import { describe, expect, it } from 'vitest';
import { marketCheckOf } from '../../market/market-check/market-check';

const idle = { checking: false, failed: false, checkedAt: 1 } as const;
const base = {
  capabilities: { loaded: true, checking: false, failed: false, checkedAt: 1 },
  versions: { checking: false, allChecking: false, modulesCheck: idle, installedRead: true },
  acting: false,
};

describe('marketCheckOf', () => {
  it('★ 两半都读完才落地；正在检查不撤掉已有结论', () => {
    expect(marketCheckOf(base)).toMatchObject({
      freshness: { loaded: true, checking: false, checkedAt: 1 },
      settled: true,
      busy: false,
    });
    expect(
      marketCheckOf({ ...base, versions: { ...base.versions, checking: true, modulesCheck: { ...idle, checking: true } } }),
    ).toMatchObject({ freshness: { checking: true }, settled: true, busy: false });
    expect(
      marketCheckOf({ ...base, capabilities: { ...base.capabilities, loaded: false } }).settled,
    ).toBe(false);
    expect(
      marketCheckOf({ ...base, versions: { ...base.versions, installedRead: false } }).settled,
    ).toBe(false);
  });

  it('★ 行检查态、页头全局检查态与忙态各按自己的口径给', () => {
    const state = marketCheckOf({
      ...base,
      capabilities: { ...base.capabilities, checking: true, checkedAt: null },
      versions: { ...base.versions, allChecking: true },
      acting: true,
    });

    expect(state.checking).toBe(true);
    expect(state.rowChecking).toBe(true);
    expect(state.capabilityReady).toBe(false);
    expect(state.busy).toBe(true);
    expect(state.headerBusy).toBe(true);
  });

  it('★ 能力读失败时页头不把自己按忙态禁用', () => {
    const state = marketCheckOf({
      ...base,
      capabilities: { loaded: false, checking: true, failed: true, checkedAt: null },
    });

    expect(state.busy).toBe(true);
    expect(state.headerBusy).toBe(false);
  });

  it('进度只透传已有的一份，不自己重算', () => {
    const progress = { done: 2, total: 5 };
    expect(marketCheckOf({ ...base, progress }).progress).toBe(progress);
  });
});
