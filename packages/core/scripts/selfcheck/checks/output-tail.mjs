import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { REPO, check, reportFindings, walk } from '../lib.mjs';

const TITLE = '★ [dsh-workbench] 输出截尾只许走 output-tail owner 的 outputTailOf / tailLines';

const OWNER = 'packages/shared/src/lib/output-tail.ts';

const HAND_TAIL = /\.split\((['"])\\n\1\)\.slice\(-/;

const CODE_FILE = /\.(?:tsx?|mjs|cjs|js)$/;

const SCOPED = /^packages\/[^/]+\/(?:src|scripts)\//;

function scannedFiles() {
  return walk(join(REPO, 'packages'), {
    match: (name) => CODE_FILE.test(name) && !name.includes('.test.'),
  }).filter((file) => SCOPED.test(relative(REPO, file).split('\\').join('/')));
}

function handTailFindings() {
  const findings = [];
  for (const file of scannedFiles()) {
    const hitLines = readFileSync(file, 'utf8')
      .split('\n')
      .flatMap((line, index) => (line.includes('split(') && HAND_TAIL.test(line) ? [index + 1] : []));
    if (hitLines.length === 0) continue;
    const repoPath = relative(REPO, file).split('\\').join('/');
    if (repoPath !== OWNER) for (const line of hitLines) findings.push(`${repoPath}:${line}`);
  }
  return findings;
}

export const checks = [
  check(TITLE, (_ctx, report) => reportFindings(report, TITLE, handTailFindings(), '手写输出截尾零命中')),
];
