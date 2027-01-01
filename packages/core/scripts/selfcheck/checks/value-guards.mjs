import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { REPO, check, reportFindings, walk } from '../lib.mjs';

const TITLE = '★ [dsh-workbench] 值守卫只许走 shared/contract/guards，不许另起同名助手';

const OWNER = 'packages/shared/src/contract/guards.ts';

const CODE = /\.(?:tsx?|jsx?|mjs|cjs)$/;

const FORBIDDEN_DEF = /(?:^|\s)(?:export\s+)?function\s+(asArgs|boxOf|objectOf|recordOrNull|recordOf|asRecord|isRecord|looseRecordOf|looseRecordOrUndefined)\s*\(/;

function localGuardFindings() {
  const findings = [];
  for (const file of walk(join(REPO, 'packages'), { match: (name) => CODE.test(name) })) {
    const repoPath = relative(REPO, file).split('\\').join('/');
    if (repoPath === OWNER || !/^packages\/[^/]+\/src\//.test(repoPath)) continue;
    if (/\.test\.[^/]+$/.test(repoPath)) continue;
    readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, index) => {
        const hit = FORBIDDEN_DEF.exec(line);
        if (hit !== null) findings.push(`${repoPath}:${index + 1} 另定义 ${hit[1]}`);
      });
  }
  return findings;
}

export const checks = [
  check(TITLE, (_ctx, report) => reportFindings(report, TITLE, localGuardFindings(), '本地值守卫副本零命中')),
];
