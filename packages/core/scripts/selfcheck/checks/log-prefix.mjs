import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { REPO, check, reportFindings, walk } from '../lib.mjs';

const TITLE = '★ [dsh-workbench] 前缀字面量只许出现在 shared log-line owner';

const OWNER = 'packages/shared/src/lib/log-line.ts';

const SCANNED = ['core', 'shared', 'adapter-runtime', 'adapter-probe', 'adapter-supply', 'adapters-default'];

const SOURCE_FILE = /(?<!\.test)\.tsx?$/;

const PREFIX = '[dsh-workbench]';

function prefixSites() {
  return SCANNED.flatMap((name) =>
    walk(join(REPO, 'packages', name, 'src'))
      .filter((file) => SOURCE_FILE.test(file))
      .flatMap((file) => {
        const repoPath = relative(REPO, file).split('\\').join('/');
        if (repoPath === OWNER) return [];
        return readFileSync(file, 'utf8')
          .split('\n')
          .flatMap((text, index) => (text.includes(PREFIX) ? [`${repoPath}:${index + 1}`] : []));
      }),
  );
}

export const checks = [
  check(TITLE, (_ctx, report) => reportFindings(report, TITLE, prefixSites(), '前缀字面量只出现在 log-line owner')),
];
