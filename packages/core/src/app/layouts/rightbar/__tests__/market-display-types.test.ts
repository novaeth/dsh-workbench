import { describe, expectTypeOf, it } from 'vitest';
import type {
  MarketDisplayState,
  MarketNoticeView,
  MarketProgress,
  TerminalState,
} from '../../market/market-rows/market-display-types';

describe('市场展示态类型', () => {
  it('进度与终态是字符串联合类型', () => {
    expectTypeOf<MarketProgress['phase']>().toMatchTypeOf<string>();
    expectTypeOf<TerminalState>().toMatchTypeOf<string>();
  });

  it('展示态带检查进度与提示', () => {
    expectTypeOf<MarketDisplayState['checkProgress']>().toMatchTypeOf<object>();
    expectTypeOf<MarketNoticeView['kind']>().toMatchTypeOf<string>();
  });
});
