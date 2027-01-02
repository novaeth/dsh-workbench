import { describe, expect, it } from 'vitest';
import { capabilityOf, libNeedOf, needStateOf } from '@dsh-workbench/shared/testing';
import { depSettledOf } from '../failure/market-failure-latest';

const LIB = libNeedOf('opencli-workflow');

describe('depSettledOf：按 shared 依赖目标核对能力清单', () => {
  it('对应依赖已 ok → 算落定', () => {
    const capabilities = { a: capabilityOf('a', [needStateOf(LIB, 'ok')]) };
    expect(depSettledOf(capabilities, 'shared:lib:opencli-workflow')).toBe(true);
  });

  it('对应依赖不是 ok → 不算落定', () => {
    const capabilities = { a: capabilityOf('a', [needStateOf(LIB, 'missing')]) };
    expect(depSettledOf(capabilities, 'shared:lib:opencli-workflow')).toBe(false);
  });

  it('bin 不在共用依赖表里、非 shared 目标也不算依赖落定', () => {
    const capabilities = { a: capabilityOf('a', [needStateOf(LIB, 'ok')]) };
    expect(depSettledOf(capabilities, 'shared:bin:gitops')).toBe(false);
    expect(depSettledOf(capabilities, 'unit:cmdb')).toBe(false);
  });
});
