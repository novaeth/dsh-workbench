import { describe, expect, it } from 'vitest';
import { coverageAggregate, coverageFindings, coverageGates } from '../rules/coverage.mjs';

const kernel = (lines, branches, functions) => ({
  lines: { pct: lines },
  branches: { pct: branches },
  functions: { pct: functions },
});

describe('coverageAggregate', () => {
  it('忽略 total 与非对象条目，空集回 null', () => {
    expect(coverageAggregate({ total: { lines: { pct: 1 } } })).toBeNull();
    expect(coverageAggregate({})).toBeNull();
    const one = coverageAggregate({ '/a': kernel(90, 80, 70), '/b': null, '/c': 'x' });
    expect(one).toEqual({ files: 1, lines: 90, branches: 80, functions: 70 });
  });

  it('均值保留原值（未四舍五入），缺项按 0 计入分母', () => {
    const agg = coverageAggregate({
      '/a': kernel(90, 80, 70),
      '/b': { lines: { pct: 80 } },
      total: kernel(100, 100, 100),
    });
    expect(agg).toEqual({ files: 2, lines: 85, branches: 40, functions: 35 });
    const third = coverageAggregate({ '/a': kernel(90, 80, 70), '/b': kernel(80, 80, 70), '/c': kernel(70, 80, 70) });
    expect(third.lines).toBeCloseTo(80, 10);
  });
});

describe('coverageFindings', () => {
  const baseline = { lines: 80, branches: 70, functions: 60 };

  it('没有 kernel / model 文件报一条', () => {
    const found = coverageFindings({ '/x/src/app/a.ts': kernel(100, 100, 100) }, baseline);
    expect(found).toHaveLength(1);
    expect(found[0].text).toBe('覆盖报告没有 kernel / model 文件');
  });

  it('缺基线报一条', () => {
    const found = coverageFindings({ '/x/src/kernel/a.ts': kernel(90, 80, 70) }, null);
    expect(found).toHaveLength(1);
    expect(found[0].text).toBe('缺少覆盖率棘轮基线');
  });

  it('没有可比对条目报一条', () => {
    const found = coverageFindings({ '/x/src/kernel/a.ts': null }, baseline);
    expect(found).toHaveLength(1);
    expect(found[0].text).toBe('覆盖率报告没有可比对的条目');
  });

  it('下跌报一条，持平不报，按模型目录也认', () => {
    const drop = coverageFindings({ '/x/src/kernel/a.ts': kernel(80, 80, 80) }, { lines: 90, branches: 80, functions: 80 });
    expect(drop).toHaveLength(1);
    expect(drop[0].text).toContain('lines 覆盖率从 90.00% 掉到 80.00%');
    expect(coverageFindings({ '/x/src/kernel/a.ts': kernel(80, 80, 80) }, { lines: 80, branches: 80, functions: 80 })).toEqual([]);
    expect(coverageFindings({ '/x/src/modules/m/model/a.ts': kernel(80, 80, 80) }, { lines: 90, branches: 80, functions: 80 })).toHaveLength(1);
  });

  it('基线缺某项指标时跳过该项', () => {
    expect(coverageFindings({ '/x/src/kernel/a.ts': kernel(80, 80, 80) }, { lines: 90 })).toHaveLength(1);
    expect(coverageFindings({ '/x/src/kernel/a.ts': kernel(80, 80, 80) }, {})).toEqual([]);
  });
});

describe('coverageGates', () => {
  it('COV-1 带 run 与 selfTest 且自测过', () => {
    expect(Object.keys(coverageGates)).toEqual(['COV-1']);
    expect(typeof coverageGates['COV-1'].run).toBe('function');
    expect(coverageGates['COV-1'].selfTest()).toBe(true);
  });
});
