import { describe, expect, it } from 'vitest';
import { opencliUsableOf, opencliUsableVerdictOf, opencliVersionOf, opencliVersionVerdictOf } from '../opencli-version';

describe('opencli 版本判定', () => {
  it('从命令输出里取第一个三段版本号', () => {
    expect(opencliVersionOf('opencli 1.2.3')).toBe('1.2.3');
    expect(opencliVersionOf('v2.3.0-rc.1\nnext')).toBe('2.3.0-rc.1');
    expect(opencliVersionOf('ok')).toBeUndefined();
  });

  it('pin 一致才算 pin；区间内非 pin 是 in-range；区间外是 out-of-range', () => {
    expect(opencliVersionVerdictOf({ version: '1.2.3', pin: '1.2.3', range: '^1.0.0' })).toBe('pin');
    expect(opencliVersionVerdictOf({ version: '1.2.4', pin: '1.2.3', range: '^1.0.0' })).toBe('in-range');
    expect(opencliVersionVerdictOf({ version: '0.9.0', pin: '1.2.3', range: '^1.0.0' })).toBe('out-of-range');
    expect(opencliVersionVerdictOf({ version: '3.0.0', pin: '3.0.0', range: '>=2.2.0 <3.0.0' })).toBe('pin');
    expect(opencliVersionVerdictOf({ version: undefined, pin: '1.2.3', range: '^1.0.0' })).toBe('unknown');
  });

  it('可用 = pin 且在区间内：越界 pin 不算可用', () => {
    expect(opencliUsableVerdictOf({ version: '2.2.0', pin: '2.2.0', range: '>=2.2.0 <3.0.0' })).toBe('pin');
    expect(opencliUsableVerdictOf({ version: '3.0.0', pin: '3.0.0', range: '>=2.2.0 <3.0.0' })).toBe('out-of-range');
    expect(opencliUsableVerdictOf({ version: '2.3.0', pin: '2.2.0', range: '>=2.2.0 <3.0.0' })).toBe('in-range');
    expect(opencliUsableVerdictOf({ version: undefined, pin: '2.2.0', range: '>=2.2.0 <3.0.0' })).toBe('unknown');
    expect(opencliUsableOf({ version: '2.2.0', pin: '2.2.0', range: '>=2.2.0 <3.0.0' })).toBe(true);
    expect(opencliUsableOf({ version: '3.0.0', pin: '3.0.0', range: '>=2.2.0 <3.0.0' })).toBe(false);
    expect(opencliUsableOf({ version: '2.3.0', pin: '2.2.0', range: '>=2.2.0 <3.0.0' })).toBe(false);
  });
});
