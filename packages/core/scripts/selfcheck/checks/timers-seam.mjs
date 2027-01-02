import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { REPO, gateSourceFace, reportFindings } from '../lib.mjs';

const TIMER_CALL = /(?<![.\w$])(setTimeout|setInterval|clearTimeout|clearInterval)\s*\(/g;

const OWNER = 'packages/shared/src/lib/timers.ts';

const SELF = 'packages/core/scripts/selfcheck/checks/timers-seam.mjs';

const PAGE_SCRIPT_WHITELIST = new Set([
  'packages/core/src/shared/api/host/host/boot-theme-guard.ts',
  'packages/core/src/modules/panels/model/diy-record/diy-record-read-scripts.ts',
]);

const TITLE = '★ 计时器只经 shared timers 接缝（setTimeout / setInterval 只许出现在 owner 与页面脚本文本白名单）';

function maskLiterals(source) {
  let out = '';
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') i += 1;
      out += '\n';
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i += 1;
      i += 2;
      out += ' ';
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      out += quote + quote;
      i += 1;
      while (i < source.length && source[i] !== quote) {
        if (source[i] === '\\') i += 1;
        if (quote === '`' && source[i] === '\n') out += '\n';
        i += 1;
      }
      i += 1;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function timerFiles() {
  return gateSourceFace().filter(
    (rel) => /\.(?:ts|tsx|mjs|cjs|js)$/.test(rel) && rel !== OWNER && rel !== SELF && !PAGE_SCRIPT_WHITELIST.has(rel),
  );
}

export function timerFindings() {
  const findings = [];
  for (const rel of timerFiles()) {
    const source = maskLiterals(readFileSync(join(REPO, rel), 'utf8'));
    for (const hit of source.matchAll(TIMER_CALL)) {
      const line = source.slice(0, hit.index).split('\n').length;
      findings.push(`${rel}:${line}`);
    }
  }
  return findings;
}

export const checks = [
  {
    title: TITLE,
    run: (_ctx, report) => reportFindings(report, TITLE, timerFindings(), '没有绕过 timers 接缝的散装计时器'),
  },
];
