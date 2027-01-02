import { join } from 'node:path';

import { REPO, check, gateSourceFace, read, reportFindings } from '../lib.mjs';

const TITLE = '★ [dsh-workbench] 前缀字面量只许出现在 shared log-line owner';

const OWNER = 'packages/shared/src/lib/log-line.ts';

const SOURCE_FILE = /\.tsx?$/;

const PREFIX = '[dsh-workbench]';

function prefixSites() {
  return gateSourceFace()
    .filter((rel) => SOURCE_FILE.test(rel))
    .flatMap((rel) => {
      if (rel === OWNER) return [];
      return read(join(REPO, rel))
        .split('\n')
        .flatMap((text, index) => (text.includes(PREFIX) ? [`${rel}:${index + 1}`] : []));
    });
}

export const checks = [
  check(TITLE, (_ctx, report) => reportFindings(report, TITLE, prefixSites(), '前缀字面量只出现在 log-line owner')),
];
