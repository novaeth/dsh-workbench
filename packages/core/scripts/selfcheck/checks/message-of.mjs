import { join, relative } from 'node:path';
import { REPO, read, walk } from '../lib.mjs';

const TITLE = '★ 错误文案只有一份（Error 的 message 走 messageOf / errorReasonOf / errorMessageOf，不手写 instanceof Error 取 message）';
const RAW = /instanceof\s+Error\b[^;]{0,220}?\.message\b/g;
const GUARDS = 'packages/shared/src/contract/guards.ts';
const IN_SCOPE = /^(?:packages\/[^/]+\/(?:src|scripts|bin)\/|scripts\/).*\.(?:ts|tsx|mjs|js)$/;
const norm = (file) => relative(REPO, file).split('\\').join('/');

const sourceFiles = () =>
  walk(REPO, { match: (name) => name !== 'client.js' })
    .map(norm)
    .filter((rel) => rel !== GUARDS && IN_SCOPE.test(rel));

export function messageOfHits(files) {
  const out = [];
  for (const { rel, text } of files) {
    for (const match of text.matchAll(RAW)) {
      out.push(`${rel}:${text.slice(0, match.index).split('\n').length}`);
    }
  }
  return out;
}

const fileOf = (rel) => ({ rel, text: read(join(REPO, rel)) });

function verdictOf(files) {
  const hits = messageOfHits(files);
  if (hits.length > 0) return { ok: false, message: `${String(hits.length)} 处手写 instanceof Error 取 message：${hits.slice(0, 8).join('；')}` };
  return { ok: true, message: `扫 ${String(files.length)} 个源文件零命中` };
}

export const checks = [
  {
    title: TITLE,
    run(_ctx, report) {
      const verdict = verdictOf(sourceFiles().map(fileOf));
      report(TITLE, verdict.ok, verdict.message);
    },
  },
];
