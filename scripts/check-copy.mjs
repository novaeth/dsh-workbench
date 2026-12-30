import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { COLLOQUIAL, INTERNAL_UI, TERMINOLOGY, UI_COLLOQUIAL, matches } from './copy-terms.mjs';
import { tooltipLengthFindings } from '../packages/module-tools/src/tooltip-length.mjs';
import { fencedBlocksOf } from './lib/markdown-fences.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FAIL_ON_RED = process.argv.includes('--fail-on-red');
const SCOPE_ARG = process.argv.find((value) => value.startsWith('--scope='));
const SCOPE = SCOPE_ARG === undefined ? 'all' : SCOPE_ARG.slice('--scope='.length);

const allowlist = JSON.parse(readFileSync(join(ROOT, 'scripts/copy-allowlist.json'), 'utf8'));
const findings = [];

function isAllowed(file, term, context) {
  return allowlist.some((entry) => {
    if (entry.file !== undefined && entry.file !== file) return false;
    if (entry.term !== undefined && entry.term !== term) return false;
    if (entry.contains !== undefined && !context.includes(entry.contains)) return false;
    return true;
  });
}

function lineAt(text, index) {
  return text.slice(0, index).split('\n').length;
}

function addFinding(file, line, severity, term, replacement, context) {
  if (isAllowed(file, term, context)) return;
  findings.push({ file, line, severity, term, replacement, context: context.trim().replace(/\s+/g, ' ').slice(0, 140) });
}

function scanValue(file, line, severity, context, mode) {
  const rules =
    mode === 'ui'
      ? [...COLLOQUIAL, ...UI_COLLOQUIAL, ...INTERNAL_UI]
      : mode === 'tool'
        ? [...COLLOQUIAL, ...TERMINOLOGY]
        : COLLOQUIAL;
  const searchable = context.replace(/\{[^}]*\}/g, '');
  for (const [term, replacement] of rules) {
    if (!matches(term, searchable)) continue;
    addFinding(file, line, severity, term, replacement, context);
  }
}

function scanMarkdown(file, severity) {
  const text = readFileSync(join(ROOT, file), 'utf8');
  const fenced = fencedBlocksOf(text).lineIndexes;
  text.split('\n').forEach((line, index) => {
    if (fenced.has(index)) return;
    scanValue(file, index + 1, severity, line, 'doc');
  });
}

function scanI18n(file) {
  const text = readFileSync(join(ROOT, file), 'utf8');
  const pattern = /'([^']+)'\s*:\s*'((?:[^'\\]|\\.)*)'/g;
  for (const match of text.matchAll(pattern)) {
    const value = match[2];
    if (!/[\u4e00-\u9fa5]/.test(value)) continue;
    scanValue(file, lineAt(text, match.index), 'error', value, 'ui');
  }
}

function scanCode(file, options = {}) {
  const text = readFileSync(join(ROOT, file), 'utf8');
  if (!/[\u4e00-\u9fa5]/.test(text)) return;
  const severity = options.severity ?? 'error';
  const mode = options.mode ?? 'tool';
  const skip = options.skip ?? /\blogger\b|\bconsole\./;
  const pattern = /(['"`])((?:[^'"`\\\n]|\\.)*[\u4e00-\u9fa5](?:[^'"`\\\n]|\\.)*)\1/g;
  for (const match of text.matchAll(pattern)) {
    const line = lineAt(text, match.index);
    const source = text.split('\n')[line - 1] ?? '';
    if (skip.test(source)) continue;
    scanValue(file, line, severity, match[2], mode);
  }
}

function scanSource(file) {
  scanCode(file, {
    severity: 'error',
    mode: 'doc',
    skip: /\blogger\b|\bconsole\.|\bhistory\.|\blocalStorage\./,
  });
}
function stringDictOf(file, exportName) {
  const text = readFileSync(join(ROOT, file), 'utf8');
  const sourceFile = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const out = {};
  for (const stmt of sourceFile.statements) {
    if (!ts.isVariableStatement(stmt)) continue;
    for (const decl of stmt.declarationList.declarations) {
      if (decl.name.getText(sourceFile) !== exportName) continue;
      let init = decl.initializer;
      while (init !== undefined && (ts.isAsExpression(init) || ts.isSatisfiesExpression(init) || ts.isParenthesizedExpression(init))) init = init.expression;
      if (init === undefined || !ts.isObjectLiteralExpression(init)) continue;
      for (const prop of init.properties) {
        if (!ts.isPropertyAssignment(prop)) continue;
        if (!ts.isStringLiteral(prop.name) && !ts.isIdentifier(prop.name)) continue;
        if (ts.isStringLiteral(prop.initializer) || ts.isNoSubstitutionTemplateLiteral(prop.initializer)) {
          out[prop.name.text] = prop.initializer.text;
        }
      }
    }
  }
  return out;
}

function workbenchDictionaries() {
  const i18n = 'packages/shared/src/i18n';
  return {
    zh: {
      ...stringDictOf(`${i18n}/settings.ts`, 'zhSettings'),
      ...stringDictOf(`${i18n}/zh.ts`, 'zh'),
      ...stringDictOf(`${i18n}/need-text.ts`, 'zhNeedText'),
    },
    en: {
      ...stringDictOf(`${i18n}/settings.ts`, 'enSettings'),
      ...stringDictOf(`${i18n}/en.ts`, 'en'),
      ...stringDictOf(`${i18n}/need-text.ts`, 'enNeedText'),
    },
  };
}

function scanTooltips() {
  const { zh, en } = workbenchDictionaries();
  const files = [...walk('packages/core/src', new Set(['__tests__', 'node_modules'])), ...walk('packages/shared/src', new Set(['__tests__', 'node_modules']))]
    .filter((file) => file.endsWith('.tsx'));
  for (const file of files) {
    const text = readFileSync(join(ROOT, file), 'utf8');
    for (const item of tooltipLengthFindings({ sourceText: text, fileName: file, zh, en, extraTargets: { MarketDefaultSwitch: ['hint'] } })) {
      const unit = item.lang === 'zh' ? '字' : '字符';
      addFinding(file, item.line, 'error', `tooltip-${item.lang}超长`, `${item.limit}${unit}以内`, `${item.text}（当前 ${item.length}${unit}）`);
    }
  }
}

function walk(dir, skip) {
  const out = [];
  for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    if (skip.has(entry.name)) continue;
    if (entry.isDirectory()) {
      out.push(...walk(path, skip));
      continue;
    }
    out.push(path);
  }
  return out;
}

const I18N = [
  'packages/shared/src/i18n/zh.ts',
  'packages/shared/src/i18n/settings.ts',
  'packages/shared/src/i18n/need-text.ts',
  'packages/shared/src/i18n/runtime-terms.ts',
  'packages/module-hello/src/messages.ts',
];
const TOOLS = walk('packages/core/src/modules', new Set(['__tests__', 'dist', 'node_modules'])).filter((file) => file.endsWith('.ts'));
const MODULE_TOOLS = [
  ...walk('packages/module-tools/src', new Set(['__tests__', 'dist', 'node_modules'])).filter((file) => file.endsWith('.mjs')),
  ...walk('packages/module-tools/bin', new Set(['node_modules'])).filter((file) => file.endsWith('.mjs')),
];
const SRC = walk('packages', new Set(['node_modules', 'dist', '__tests__', '.runtime', 'coverage', 'scripts', 'bin']))
  .filter((file) => file.includes('/src/'))
  .filter((file) => file.endsWith('.ts') || file.endsWith('.tsx'));
const SKILLS = walk('packages/core/skills', new Set(['node_modules'])).filter(
  (file) => file.endsWith('.md') && !file.endsWith('/COPY.md'),
);
const DOCS = [
  'README.md',
  'packages/module-tools/README.md',
  ...walk('packages/module-tools/template-diy', new Set(['node_modules'])).filter((file) => file.endsWith('.md')),
  'packages/core/README.md',
  ...walk('packages/docs/site/desktop/views', new Set(['node_modules'])).filter((file) => file.endsWith('.md')),
];

if (SCOPE === 'all' || SCOPE === 'ui') I18N.forEach(scanI18n);
if (SCOPE === 'all' || SCOPE === 'ui') scanTooltips();
if (SCOPE === 'all' || SCOPE === 'tools') TOOLS.forEach((file) => scanCode(file));
if (SCOPE === 'all' || SCOPE === 'tools') MODULE_TOOLS.forEach((file) => scanCode(file));
if (SCOPE === 'all' || SCOPE === 'src') SRC.forEach(scanSource);
if (SCOPE === 'all' || SCOPE === 'docs') {
  SKILLS.forEach((file) => scanMarkdown(file, 'warn'));
  DOCS.forEach((file) => scanMarkdown(file, 'warn'));
}

const errors = findings.filter((item) => item.severity === 'error');
const warnings = findings.filter((item) => item.severity === 'warn');
const byTerm = new Map();
for (const item of findings) byTerm.set(item.term, (byTerm.get(item.term) ?? 0) + 1);

console.log(`文案检查：${FAIL_ON_RED ? 'fail-on-red' : 'report-only'}，范围 ${SCOPE}`);
console.log(`错误 ${errors.length} 条；提醒 ${warnings.length} 条；命中词 ${byTerm.size} 个`);
console.log(
  [...byTerm.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([term, count]) => `${term}×${count}`)
    .join('  '),
);
console.log('');
for (const item of [...errors, ...warnings]) {
  const label = item.severity === 'error' ? '错误' : '提醒';
  const fix = item.replacement === '' ? '删掉' : `改成「${item.replacement}」`;
  console.log(`${item.file}:${item.line}  [${label}]  ${item.term} → ${fix}  | ${item.context}`);
}

if (FAIL_ON_RED && errors.length > 0) process.exit(1);
