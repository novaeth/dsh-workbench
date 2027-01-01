import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { REPO, check, reportFindings, walkCode } from '../lib.mjs';

const TITLE = '★ src 导出必须有引用：无人消费的导出不留在模块接口上';

const SCAN_PACKAGES = ['core', 'shared', 'adapter-runtime', 'adapter-probe', 'adapter-supply'];

const DECL = /^\s*export\s+(?:declare\s+)?(?:async\s+)?(?:function|const|let|class|type|interface|enum)\s+([A-Za-z_$][\w$]*)/gm;

const TOKEN = /[A-Za-z_$][\w$]*/g;

function relOf(file) {
  return relative(REPO, file).split('\\').join('/');
}

function isScannedSource(rel) {
  if (!SCAN_PACKAGES.some((name) => rel.startsWith(`packages/${name}/src/`))) return false;
  if (/\.(?:tsx?|mjs|js)$/.test(rel) === false) return false;
  if (rel.includes('/__tests__/') || /\.test\.[^.]+$/.test(rel) || rel.endsWith('.d.ts')) return false;
  return true;
}

function isPublicEntry(rel) {
  if (rel === 'packages/core/src/app/client.tsx') return true;
  return /\/(?:contract|i18n|testing)\//.test(rel);
}

export function unusedExportsOf(files) {
  const counts = new Map();
  for (const file of files) {
    for (const token of file.text.match(TOKEN) ?? []) counts.set(token, (counts.get(token) ?? 0) + 1);
  }
  const findings = [];
  for (const file of files) {
    if (isScannedSource(file.rel) === false || isPublicEntry(file.rel)) continue;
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
  const files = walkCode(REPO).map((file) => ({ rel: relOf(file), text: readText(file) }));
  return unusedExportsOf(files);
}

function readText(file) {
  return readFileSync(file, 'utf8');
}

export const checks = [
  check(TITLE, (_ctx, report) => reportFindings(report, TITLE, repoUnusedExports(), '公开入口外的 src 导出都有引用')),
];
