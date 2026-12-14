import { existsSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

import { REPO, read, walk } from '../lib.mjs';

const MANIFEST = join(REPO, 'packages', 'core', 'scripts', 'selfcheck', 'deployment-landings.json');
const PACKAGES = join(REPO, 'packages');
const CODE = /\.(?:ts|tsx|mjs|cjs|js)$/u;
const SKIP = /(?:^|\/)(?:__tests__|contract|fixtures?|dist|coverage|site-dist|selfcheck)(?:\/|$)/u;
const PREFILTER = /deployment|electron|dshDesktop|userAgent|data-platform/u;
const DEPLOYMENT_WORDS = new Set(['desktop', 'web']);
const RUNTIME_WORDS = new Set(['electron', 'node']);
const SHELL_WORDS = new Set(['electron', 'browser']);
const MODES = ['web', 'desktop'];

const TITLE =
  '★ dsh / Desktop 的差异只在登记落点：原始信号、部署分支、两侧测试与登记表一致';

function normal(path) {
  return path.split('\\').join('/');
}

function scriptKindOf(name) {
  if (name.endsWith('.tsx')) return ts.ScriptKind.TSX;
  if (name.endsWith('.js') || name.endsWith('.mjs') || name.endsWith('.cjs')) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

function nameOf(node) {
  let one = node;
  while (one !== undefined && ts.isParenthesizedExpression(one)) one = one.expression;
  if (one === undefined) return undefined;
  if (ts.isIdentifier(one)) return one.text;
  if (ts.isPropertyAccessExpression(one)) return one.name.text;
  return undefined;
}

function stringOf(node) {
  let one = node;
  while (one !== undefined && ts.isParenthesizedExpression(one)) one = one.expression;
  if (one === undefined) return undefined;
  if (ts.isStringLiteral(one) || ts.isNoSubstitutionTemplateLiteral(one)) return one.text;
  return undefined;
}

function scanSource(text, name = 'probe.ts') {
  const source = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, scriptKindOf(name));
  const raw = [];
  const branches = [];
  const lineOf = (node) => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  const mark = (list, node, reason) => {
    list.push({ line: lineOf(node), reason });
  };
  const visit = (node) => {
    if (ts.isPropertyAccessExpression(node)) {
      if (node.name.text === 'electron') {
        const versions = node.expression;
        if (
          ts.isPropertyAccessExpression(versions) &&
          versions.name.text === 'versions'
        ) {
          mark(raw, node, 'process.versions.electron');
        }
      }
      if (node.name.text === 'dshDesktop') mark(raw, node, 'dshDesktop');
      if (
        node.name.text === 'userAgent' &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'navigator'
      ) {
        mark(raw, node, 'navigator.userAgent');
      }
    }
    if (ts.isStringLiteral(node) && node.text === 'data-platform' && !ts.isTypeNode(node.parent)) {
      mark(raw, node, 'data-platform');
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'deploymentOf') {
      mark(branches, node, 'deploymentOf()');
    }
    if (
      ts.isBinaryExpression(node) &&
      (node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        node.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
        node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken ||
        node.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsToken)
    ) {
      const left = nameOf(node.left);
      const right = nameOf(node.right);
      const leftText = stringOf(node.left);
      const rightText = stringOf(node.right);
      const hit = (field, words) =>
        (left === field && rightText !== undefined && words.has(rightText)) ||
        (right === field && leftText !== undefined && words.has(leftText));
      if (hit('deployment', DEPLOYMENT_WORDS)) mark(branches, node, 'deployment');
      if (hit('runtime', RUNTIME_WORDS)) mark(branches, node, 'runtime');
      if (hit('shell', SHELL_WORDS)) mark(branches, node, 'shell');
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { raw, branches };
}

function sourceFiles() {
  const out = [];
  for (const entry of readdirSync(PACKAGES, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    for (const sub of ['src', 'scripts', 'bin']) {
      for (const file of walk(join(PACKAGES, entry.name, sub))) {
        if (!CODE.test(file)) continue;
        const rel = normal(relative(REPO, file));
        if (SKIP.test(rel)) continue;
        const text = read(file);
        if (!PREFILTER.test(text)) continue;
        out.push({ rel, text });
      }
    }
  }
  return out;
}

function entriesOf(manifest, group) {
  return Object.entries(manifest[group] ?? {}).filter(([, entry]) => typeof entry?.path === 'string');
}

function testFindings(label, path, tests, findings) {
  if (tests === undefined || tests === null || Object.keys(tests).length === 0) {
    findings.push(label + '（' + path + '）没登记测试');
    return;
  }
  for (const mode of MODES) {
    const list = Array.isArray(tests[mode]) ? tests[mode] : [];
    if (list.length === 0) {
      findings.push(label + '（' + path + '）的 ' + mode + ' 分支没登记测试');
      continue;
    }
    for (const test of list) {
      if (!existsSync(join(REPO, test))) findings.push(label + ' 登记的测试不存在：' + test);
    }
  }
}

export const checks = [
  {
    title: TITLE,
    run(_ctx, report) {
      const manifest = JSON.parse(read(MANIFEST));
      const findings = [];
      const sources = new Map(entriesOf(manifest, 'sources').map(([id, entry]) => [normal(entry.path), { id, ...entry }]));
      const branches = new Map(entriesOf(manifest, 'branches').map(([id, entry]) => [normal(entry.path), { id, ...entry }]));
      const exempt = new Set(Object.keys(manifest.exempt ?? {}).map(normal));
      const seenSources = new Set();
      const seenBranches = new Set();
      let rawCount = 0;
      let branchCount = 0;

      for (const { rel, text } of sourceFiles()) {
        const found = scanSource(text, rel);
        rawCount += found.raw.length;
        branchCount += found.branches.length;
        if (found.raw.length > 0) {
          if (sources.has(rel) || exempt.has(rel)) seenSources.add(rel);
          else {
            const first = found.raw[0];
            findings.push(rel + ':' + String(first.line) + ' 直接读部署原始信号（' + first.reason + '），只能放在 host/client surface');
          }
        }
        if (found.branches.length > 0) {
          if (sources.has(rel)) seenSources.add(rel);
          else if (branches.has(rel)) seenBranches.add(rel);
          else if (!exempt.has(rel)) {
            const first = found.branches[0];
            findings.push(rel + ':' + String(first.line) + ' 出现部署分支（' + first.reason + '），登记表里没有它');
          }
        }
      }

      for (const [path, entry] of sources) {
        if (!seenSources.has(path)) findings.push('登记为 source，但源码里没有部署信号：' + path);
        if (Object.keys(entry.tests ?? {}).length > 0) testFindings('source ' + entry.id, path, entry.tests, findings);
      }
      for (const [path, entry] of branches) {
        if (!seenBranches.has(path)) findings.push('登记为 branch，但源码里没有部署分支：' + path);
        testFindings('branch ' + entry.id, path, entry.tests, findings);
      }

      const negative =
        scanSource('const x = process.versions.electron;', 'probe.ts').raw.length === 1 &&
        scanSource("if (x.deployment === 'desktop') {}", 'probe.ts').branches.length === 1 &&
        scanSource("if (deployment === 'web') {}", 'probe.ts').branches.length === 1 &&
        scanSource('deploymentOf()', 'probe.ts').branches.length === 1 &&
        scanSource("export type T = 'web' | 'desktop';", 'probe.ts').branches.length === 0 &&
        scanSource('const x = hostSurface().capabilities.pageDebug;', 'probe.ts').raw.length === 0 &&
        scanSource("getAttribute('data-platform')", 'probe.ts').raw.length === 1;

      if (!negative) findings.push('判据自己的负例没过：扫描不可信');

      report(
        TITLE,
        findings.length === 0,
        findings.length === 0
          ? String(sources.size) + ' 个 source / ' + String(branches.size) + ' 个 branch 都在登记表里；扫描 ' + String(rawCount) + ' 处原始信号、' + String(branchCount) + ' 处部署分支；web / desktop 两侧测试都登记且存在（判据负例也过）'
          : findings.join(' · '),
      );
    },
  },
];
