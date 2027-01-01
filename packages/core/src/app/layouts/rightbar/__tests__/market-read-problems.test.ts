import { describe, expect, it } from 'vitest';
import type { ClientFacts, MarketReadState } from '../../market/market-rows/market-display';
import { deriveMarketDisplay, emptyMarketSnapshot } from '../../market/market-rows/market-display';

const client: ClientFacts = { clientSessionStartedAt: 0 };

const displayOf = (state?: MarketReadState) =>
  deriveMarketDisplay({ snapshot: emptyMarketSnapshot(), facts: client, rows: [], readState: state });

describe('市场读失败单据：唯一来源是 MarketDisplayState', () => {
  it('清单超时压过版本失败', () => {
    const display = displayOf({
      problems: {
        manifests: { kind: 'manifests-timeout', detail: 'timed out' },
        versions: { kind: 'versions', detail: 'v' },
      },
    });
    expect(display.problems.list).toEqual({ kind: 'manifests-timeout', detail: 'timed out' });
    expect(display.problems.capability).toBeNull();
    expect(display.problems.plugins).toBeNull();
    expect(display.readFailure).toBe('timed out');
  });

  it('清单普通失败不压版本失败', () => {
    const display = displayOf({
      problems: {
        manifests: { kind: 'manifests', detail: 'EACCES' },
        versions: { kind: 'versions', detail: 'v' },
      },
    });
    expect(display.problems.list).toEqual({ kind: 'versions', detail: 'v' });
    expect(display.readFailure).toBe('v');
  });

  it('只有清单失败时仍出清单单据', () => {
    const display = displayOf({ problems: { manifests: { kind: 'manifests', detail: 'EACCES' } } });
    expect(display.problems.list).toEqual({ kind: 'manifests', detail: 'EACCES' });
  });

  it('插件与能力各有自己的单据，不混进清单', () => {
    const display = displayOf({
      problems: {
        capability: { kind: 'capability' },
        plugins: { kind: 'plugins', detail: 'plugins down' },
      },
    });
    expect(display.problems.capability).toEqual({ kind: 'capability' });
    expect(display.problems.plugins).toEqual({ kind: 'plugins', detail: 'plugins down' });
    expect(display.problems.list).toBeNull();
  });

  it('没有读失败时三份都是 null', () => {
    const display = displayOf();
    expect(display.problems).toEqual({ capability: null, list: null, plugins: null });
    expect(display.readFailure).toBeNull();
  });

  it('依赖未知也由 display 判：缺失 / unchecked 才是未知', () => {
    const display = displayOf({
      capabilities: {
        zd: { status: 'unchecked' },
        ok: { status: 'ok' },
        bad: { status: 'degraded' },
      },
    });
    expect(display.depsUnknownOf('zd')).toBe(true);
    expect(display.depsUnknownOf('ok')).toBe(false);
    expect(display.depsUnknownOf('bad')).toBe(false);
    expect(display.depsUnknownOf('absent')).toBe(true);
  });

  it('能力整份没回来时所有依赖都算未知', () => {
    expect(displayOf().depsUnknownOf('zd')).toBe(true);
    expect(displayOf({ capabilities: null }).depsUnknownOf('zd')).toBe(true);
  });
});
