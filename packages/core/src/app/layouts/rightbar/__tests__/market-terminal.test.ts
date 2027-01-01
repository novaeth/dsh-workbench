import { describe, expect, it } from 'vitest';
import type { Translate } from '@dsh-workbench/shared';
import { terminalTextOf, toneOfTerminal } from '../../market/market-state/market-terminal';

const t = ((key: string) => {
  if (
    key === 'panels.market.terminalUnconfirmed' ||
    key === 'panels.market.terminalUnknown' ||
    key === 'panels.market.unchecked'
  ) {
    return '状态未知';
  }
  return key;
}) as Translate;

const en = ((key: string) => {
  if (key === 'panels.market.terminalUnknown' || key === 'panels.market.terminalUnconfirmed') return 'Unknown';
  if (key === 'panels.market.unchecked') return 'unknown';
  return key;
}) as Translate;

describe('市场终态：文案与颜色只有一份', () => {
  it('★ 终态文案和状态文案相同时不重复', () => {
    expect(terminalTextOf('状态未知', 'unconfirmed', t)).toBeUndefined();
    expect(terminalTextOf('状态未知', 'unknown', t)).toBeUndefined();
    expect(terminalTextOf('已安装', 'unconfirmed', t)).toBe('状态未知');
    expect(terminalTextOf('状态未知', 'probe-timeout', t)).toBe('panels.market.terminalTimeout');
    expect(terminalTextOf('未生效', 'restart-required', t)).toBe('panels.market.terminalRestart');
    expect(terminalTextOf(undefined, 'unknown', t)).toBe('状态未知');
    expect(terminalTextOf('unknown', 'unknown', en)).toBeUndefined();
    expect(terminalTextOf('unknown', 'unconfirmed', en)).toBeUndefined();
  });

  it('★ 只有操作失败用红色', () => {
    expect(toneOfTerminal('failed')).toBe('danger');
    for (const terminal of ['unknown', 'probe-timeout', 'restart-required', 'unconfirmed'] as const) {
      expect(toneOfTerminal(terminal)).toBe('warning');
    }
  });
});
