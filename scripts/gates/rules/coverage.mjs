import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, read } from '../lib.mjs';
import { fail, finding, verdictOf, withGate } from './common.mjs';

const COVERAGE_BASELINE = join(ROOT, 'packages/core/arch.coverage.json');

export function coverageAggregate(summary) {
  const entries = Object.entries(summary)
    .filter(([key]) => key !== 'total')
    .map(([, entry]) => entry)
    .filter((entry) => typeof entry === 'object' && entry !== null);
  if (entries.length === 0) return null;
  const mean = (pick) =>
    entries.reduce((sum, entry) => sum + (typeof pick(entry) === 'number' ? pick(entry) : 0), 0) / entries.length;
  return {
    files: entries.length,
    lines: mean((entry) => entry.lines?.pct),
    branches: mean((entry) => entry.branches?.pct),
    functions: mean((entry) => entry.functions?.pct),
  };
}

export function coverageFindings(summary, baseline) {
  const keys = Object.keys(summary).filter(
    (key) => key.includes('/src/kernel/') || /\/src\/modules\/[^/]+\/model\//.test(key),
  );
  if (keys.length === 0) {
    return [finding('packages/core/coverage/coverage-summary.json', 1, '覆盖报告没有 kernel / model 文件', '先跑 coverage 再评')];
  }
  if (baseline === null || baseline === undefined) {
    return [finding('packages/core/arch.coverage.json', 1, '缺少覆盖率棘轮基线', '先跑 coverage，再跑 arch-guard --update-coverage，并把 arch.coverage.json 提交')];
  }
  const current = coverageAggregate(summary);
  if (current === null) {
    return [finding('packages/core/coverage/coverage-summary.json', 1, '覆盖率报告没有可比对的条目', '先跑 coverage 再评')];
  }
  const out = [];
  for (const metric of ['lines', 'branches', 'functions']) {
    const previous = baseline[metric];
    if (typeof previous !== 'number') continue;
    if (current[metric] + 1e-9 < previous) {
      out.push(
        finding(
          'packages/core/arch.coverage.json',
          1,
          `${metric} 覆盖率从 ${previous.toFixed(2)}% 掉到 ${current[metric].toFixed(2)}%`,
          '把丢掉的测试补回来；确要下调就显式改基线并提交',
        ),
      );
    }
  }
  return out;
}

export const coverageGates = {
  'COV-1': withGate(() => {
      const file = join(ROOT, 'packages/core/coverage/coverage-summary.json');
      if (!existsSync(file)) return fail([finding('packages/core/coverage/coverage-summary.json', 1, '缺覆盖率报告', '先跑 coverage 再评')]);
      let baseline = null;
      if (existsSync(COVERAGE_BASELINE)) {
        try {
          baseline = JSON.parse(read(COVERAGE_BASELINE));
        } catch {
          return fail([finding('packages/core/arch.coverage.json', 1, '覆盖率棘轮基线无法解析', '删掉它并用 arch-guard --update-coverage 重新生成')]);
        }
      }
      const findings = coverageFindings(JSON.parse(read(file)), baseline);
      return verdictOf(findings, '关键文件覆盖率与棘轮都通过');
    }, () => {
      const summary = {
        '/x/src/kernel/a.ts': { lines: { pct: 90 }, branches: { pct: 80 }, functions: { pct: 70 } },
      };
      const baseline = { lines: 80, branches: 70, functions: 60 };
      return (
        coverageFindings({}, null).length === 1 &&
        coverageFindings(summary, baseline).length === 0 &&
        coverageFindings(summary, { lines: 95, branches: 70, functions: 60 }).length === 1
      );
    }),
};

