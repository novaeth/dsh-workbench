export const MARKERS = [
  'dev-fixtures',
  'dev-plugin',
  'dsh-workbench/testkit',
  '__fixture/',
  'wbScene',
  'wbHost',
  'wbMock',
  'MockStrip',
  'useFixturePick',
  'mockModeOn',
  'crashModeOn',
  'wb-fixture',
  'BoardMockStrip',
  'gate-mock',
  'kit-preview',
];

export const MARKERS_CI = ['mockstrip', 'wb-mock'];

export const FIXTURE_NAME_PATTERNS = [
  'dev/',
  'dev-plugin',
  'dev-fixtures',
  'fixture-unit-mock',
  'board-mock',
  'market-mock',
  'market-installed-mock',
  'market-mock-types',
  'panel-mock',
  'add-module-mock',
  'gate-mock',
  'boardmockstrip',
  'kit-preview',
  'mock-mode',
  'use-fixture-pick',
  '__tests__',
];

const CONTENT_EXEMPT_EXT = /\.(md|markdown)$/i;

export function isAuditScope(entry) {
  return entry === 'client.js' || entry === 'dist' || entry.startsWith('dist/');
}

const NON_PRODUCT_DIRS = new Set(['bin', 'profile', 'preset', 'skills', 'vendor']);
const NON_PRODUCT_EXT = /\.(md|yml|yaml|svg|sh|mjs|json|txt|html)$/;
export function isNonProductEntry(entry) {
  return NON_PRODUCT_DIRS.has(entry) || NON_PRODUCT_EXT.test(entry);
}

export function contentFindings(files, readText) {
  const findings = [];
  for (const rel of files) {
    if (CONTENT_EXEMPT_EXT.test(rel)) continue;
    const text = readText(rel);
    if (text === undefined) continue;
    const lower = text.toLowerCase();
    const hits = MARKERS.filter((one) => text.includes(one));
    for (const one of MARKERS_CI) {
      if (lower.includes(one) && !hits.includes(one)) hits.push(`${one}（忽略大小写）`);
    }
    if (hits.length > 0) findings.push({ file: rel, markers: hits });
  }
  return findings;
}

export function nameFindings(files) {
  const findings = [];
  for (const rel of files) {
    const lower = rel.toLowerCase();
    const hits = FIXTURE_NAME_PATTERNS.filter((one) => lower.includes(one));
    if (hits.length > 0) findings.push({ file: rel, patterns: hits });
  }
  return findings;
}

export function coverageFindings({ entries, files, audited = files.filter(isAuditScope) }) {
  const seen = new Set(audited);
  const findings = [];
  for (const entry of entries) {
    if (!isAuditScope(entry)) {
      if (!isNonProductEntry(entry)) findings.push({ file: entry, reason: '出货清单里没被审计的新项' });
      continue;
    }
    if (files.includes(entry)) {
      if (!seen.has(entry)) findings.push({ file: entry, reason: '不在审计集合里' });
      continue;
    }
    const children = files.filter((one) => one.startsWith(`${entry}/`)).sort();
    if (children.length === 0) {
      findings.push({ file: entry, reason: '本次审计的树里没有这份产物（构建没跑？）' });
      continue;
    }
    for (const rel of children) {
      if (!seen.has(rel)) findings.push({ file: rel, reason: '不在审计集合里' });
    }
  }
  return findings;
}

export function auditTree({ entries, files, readText }) {
  const audited = files.filter(isAuditScope);
  const findings = [];
  findings.push(...contentFindings(files, readText).map((one) => ({ check: 'M1', ...one })));
  findings.push(...nameFindings(files).map((one) => ({ check: 'M2', ...one })));
  findings.push(...coverageFindings({ entries, files, audited }).map((one) => ({ check: 'M3', ...one })));
  if (audited.length === 0) {
    findings.push({ check: 'M3', file: '构建产物', reason: '审计集合是空的（构建没跑？）' });
  }
  return findings;
}

export function looksLikeDevBuild({ files, readText, m1Files }) {
  if (m1Files.length === 0) return false;
  if (!m1Files.every((file) => file === 'client.js' || file.startsWith('dist/client/'))) return false;
  if (!files.includes('dist/host/index.js')) return false;
  return contentFindings(['dist/host/index.js'], readText).length === 0;
}

export function alwaysShippedGaps(alwaysShipped, scanFiles) {
  const seen = new Set(scanFiles);
  return alwaysShipped.filter((one) => !seen.has(one));
}
