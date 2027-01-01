import { join, relative } from 'node:path';
import { REPO, read, walk } from '../lib.mjs';

const TITLE = '★ 错误文案只有一份（Error 的 message 走 messageOf / errorReasonOf / errorMessageOf，不手写 instanceof Error 取 message）';
const RAW = /instanceof\s+Error\b[^;]{0,220}?\.message\b/g;
const GUARDS = 'packages/shared/src/contract/guards.ts';

const sourceFiles = () =>
  walk(join(REPO, 'packages'), { match: (name) => /\.(?:ts|tsx|mjs)$/.test(name) }).filter((file) =>
    /[\\/]packages[\\/][^\\/]+[\\/]src[\\/]/.test(file),
  );

export const checks = [
  {
    title: TITLE,
    run(_ctx, report) {
      const findings = [];
      let scanned = 0;
      for (const file of sourceFiles()) {
        const rel = relative(REPO, file).split('\\').join('/');
        if (rel === GUARDS) continue;
        scanned += 1;
        const source = read(file);
        for (const match of source.matchAll(RAW)) {
          const line = source.slice(0, match.index).split('\n').length;
          findings.push(`${rel}:${line}`);
        }
      }
      report(
        TITLE,
        findings.length === 0,
        findings.length === 0
          ? `扫 ${String(scanned)} 个源文件零命中`
          : `${String(findings.length)} 处手写 instanceof Error 取 message：${findings.slice(0, 8).join('；')}`,
      );
    },
  },
];
