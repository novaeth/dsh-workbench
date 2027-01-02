import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { REPO, check, gateSourceFace, reportFindings, walkCode } from '../lib.mjs';

const TITLE = '★ src 导出必须有引用：无人消费的导出不留在模块接口上';

const DECL = /^\s*export\s+(?:declare\s+)?(?:async\s+)?(?:function|const|let|class|type|interface|enum)\s+([A-Za-z_$][\w$]*)/gm;

const TOKEN = /[A-Za-z_$][\w$]*/g;

function relOf(file) {
  return relative(REPO, file).split('\\').join('/');
}

function isTestFile(rel) {
  return rel.includes('/__tests__/') || /\.(?:test|spec)\.[^.]+$/.test(rel);
}

function isScannedSource(rel) {
  if (!/^(?:packages\/[^/]+\/(?:src|scripts|bin)\/|scripts\/)/.test(rel)) return false;
  if (/\.(?:tsx?|mjs|js)$/.test(rel) === false) return false;
  if (isTestFile(rel) || rel.endsWith('.d.ts')) return false;
  return true;
}

function isPublicEntry(rel) {
  if (rel === 'packages/core/src/app/client.tsx') return true;
  return /\/(?:contract|i18n|testing)\//.test(rel);
}

export function unusedExportsOf(files, face = undefined) {
  const counts = new Map();
  for (const file of files) {
    if (isTestFile(file.rel)) continue;
    for (const token of file.text.match(TOKEN) ?? []) counts.set(token, (counts.get(token) ?? 0) + 1);
  }
  const findings = [];
  for (const file of files) {
    if ((face === undefined ? isScannedSource(file.rel) === false : face.has(file.rel) === false) || isPublicEntry(file.rel)) continue;
    for (const match of file.text.matchAll(DECL)) {
      const name = match[1];
      if ((counts.get(name) ?? 0) > 1) continue;
      const line = file.text.slice(0, match.index).split('\n').length;
      findings.push(`${file.rel}:${String(line)} ${name}`);
    }
  }
  return findings;
}

function repoUnusedExports() {
  const face = new Set(gateSourceFace());
  const files = walkCode(REPO).map((file) => ({ rel: relOf(file), text: readText(file) }));
  return unusedExportsOf(files, face).filter((hit) => hit !== 'packages/core/scripts/dsh-client-store-stub.ts:6 createSnapshotStore' && hit !== 'packages/core/scripts/dsh-primitives-stub.ts:13 PathLabel');
}

function readText(file) {
  return readFileSync(file, 'utf8');
}

export const checks = [
  check(TITLE, (_ctx, report) => reportFindings(report, TITLE, repoUnusedExports(), '公开入口外的 src 导出都有引用')),
];
