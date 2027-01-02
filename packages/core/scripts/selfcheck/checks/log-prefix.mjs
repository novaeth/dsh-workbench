import { join } from 'node:path';

import { REPO, check, gateSourceFace, read, reportFindings } from '../lib.mjs';

const TITLE = '★ [dsh-workbench] 前缀字面量只许出现在 shared log-line owner';

const CONSOLE_TITLE = '★ 宿主侧 console 日志首参必须包住 logLineOf，不许裸写';

const OWNER = 'packages/shared/src/lib/log-line.ts';

const SOURCE_FILE = /\.tsx?$/;

const PREFIX = '[dsh-workbench]';

const CONSOLE_CALL = /console\.(?:log|warn|error|info|debug)\s*\(/g;

const HOST_SCOPES = [
  /^packages\/shared\/src\/host\//,
  /^packages\/core\/src\/shared\/api\/host\//,
  /^packages\/core\/src\/kernel\/host\//,
  /^packages\/core\/src\/app\/host\//,
  /^packages\/core\/src\/modules\/[^/]+\/model\//,
];

function isHostSource(rel) {
  return HOST_SCOPES.some((pattern) => pattern.test(rel));
}

export function consoleLogHits(files) {
  return files
    .filter(({ rel }) => isHostSource(rel))
    .flatMap(({ rel, text }) => {
      const hits = [];
      for (const match of text.matchAll(CONSOLE_CALL)) {
        const index = match.index ?? 0;
        const line = text.slice(0, index).split('\n').length;
        if (text.split('\n')[line - 1].trimStart().startsWith('//')) continue;
        const after = text.slice(index + match[0].length).trimStart();
        if (/^logLineOf\s*\(/.test(after)) continue;
        hits.push(`${rel}:${line}`);
      }
      return hits;
    });
}

function consoleSites() {
  return consoleLogHits(gateSourceFace().map((rel) => ({ rel, text: read(join(REPO, rel)) })));
}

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
  check(CONSOLE_TITLE, (_ctx, report) =>
    reportFindings(report, CONSOLE_TITLE, consoleSites(), '宿主侧 console.* 首参必须是 logLineOf(...)'),
  ),
];
