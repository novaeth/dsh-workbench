import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { REPO, read, walk } from '../lib.mjs';

const TITLE = '★ 错误文案只有一份（Error 的 message 走 messageOf，不手写 instanceof Error 三元）';
const RAW = /instanceof\s+Error\s*\?\s*[A-Za-z_$][\w$.]*\.message\s*:\s*String\(/g;
const GUARDS = 'packages/shared/src/contract/guards.ts';

function sourceFiles() {
  const out = [];
  for (const entry of readdirSync(join(REPO, 'packages'), { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    for (const file of walk(join(REPO, 'packages', entry.name, 'src'))) {
      if (file.endsWith('.ts') || file.endsWith('.tsx')) out.push(file);
    }
  }
  return out;
}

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
          : `${String(findings.length)} 处手写三元：${findings.slice(0, 8).join('；')}`,
      );
    },
  },
];
