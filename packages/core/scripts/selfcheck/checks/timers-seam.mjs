import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { PKG, SHARED_SRC, SRC, reportFindings, walk } from '../lib.mjs';

const TIMER_GLOBAL = /\b(?:window|globalThis)\.(?:setTimeout|clearTimeout|setInterval|clearInterval)\b/g;

const ROOT = join(PKG, '..', '..');

const OWNER = 'packages/shared/src/lib/timers.ts';

const TITLE = '★ 计时器只经 shared timers 接缝（window / globalThis 计时器只许出现在 owner）';

function timerFiles() {
  const match = (name) => (name.endsWith('.ts') || name.endsWith('.tsx')) && !name.endsWith('.test.ts') && !name.endsWith('.test.tsx');
  return [SRC, SHARED_SRC].flatMap((root) => walk(root, { match }));
}

function timerFindings() {
  const findings = [];
  for (const file of timerFiles()) {
    const repoPath = relative(ROOT, file).split('\\').join('/');
    if (repoPath === OWNER) continue;
    const source = readFileSync(file, 'utf8');
    for (const hit of source.matchAll(TIMER_GLOBAL)) {
      const line = source.slice(0, hit.index).split('\n').length;
      findings.push(`${repoPath}:${line}`);
    }
  }
  return findings;
}

export const checks = [
  {
    title: TITLE,
    run: (_ctx, report) => reportFindings(report, TITLE, timerFindings(), '没有绕过 timers 接缝的 window / globalThis 计时器'),
  },
];
