import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { messageOf } from '../packages/shared/src/contract/guards.ts';
import ts from 'typescript';
import {
  BUCKET_ORDER,
  bucketOf,
  keyOf,
  observableIn,
  surplus,
  swallowSiteOf,
  textOf,
} from './swallow-rules.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE = join(ROOT, '.swallow-baseline.json');
const TARGETS = ['packages', 'scripts'];
const SKIP_DIRS = new Set(['node_modules', 'dist', 'coverage', 'site-dist', '__tests__', 'vendor', 'test']);
const SOURCE = /\.(?:ts|tsx|mjs|cjs|js)$/;
const GENERATED = /(?:^|[\\/])(?:client|client\.body)\.js$|\.generated\.[cm]?[jt]sx?$/;
const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
const TOP_LIMIT = 12;
const LIST_LIMIT = 25;

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(full, out);
      continue;
    }
    if (!SOURCE.test(entry.name) || TEST_FILE.test(entry.name) || entry.name.endsWith('.d.ts')) continue;
    if (GENERATED.test(full)) continue;
    out.push(full);
  }
  return out;
}

function sourceFiles() {
  const out = [];
  for (const target of TARGETS) {
    const dir = join(ROOT, target);
    if (!existsSync(dir)) continue;
    walk(dir, out);
  }
  return out.sort();
}

function scriptKind(file) {
  if (file.endsWith('.tsx')) return ts.ScriptKind.TSX;
  if (file.endsWith('.ts')) return ts.ScriptKind.TS;
  return ts.ScriptKind.JS;
}

function lineAt(sf, node) {
  return sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
}

function scan(file) {
  const text = readFileSync(file, 'utf8');
  if (!/\bcatch\b/.test(text)) return { catches: 0, dotcatches: 0, sites: [] };
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKind(file));
  const hits = [];
  let catches = 0;
  let dotcatches = 0;
  const rel = relative(ROOT, file).split('\\').join('/');
  const consider = (kind, body, bucket, line) => {
    const site = swallowSiteOf({ file: rel, line, kind, body, bucket });
    if (site !== undefined) hits.push(site);
  };
  const visit = (node) => {
    if (ts.isCatchClause(node)) {
      catches += 1;
      if (!observableIn(node.block, sf)) {
        consider('catch', textOf(node.block, sf), bucketOf(node.block.statements, undefined, sf), lineAt(sf, node));
      }
    }
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'catch'
    ) {
      dotcatches += 1;
      const handler = node.arguments[0];
      if (handler === undefined) {
        consider('dotcatch', '', 'empty', lineAt(sf, node));
      } else if (
        (ts.isArrowFunction(handler) || ts.isFunctionExpression(handler)) &&
        !observableIn(handler.body, sf)
      ) {
        const block = ts.isBlock(handler.body) ? handler.body : undefined;
        consider(
          'dotcatch',
          textOf(handler, sf),
          bucketOf(block?.statements ?? [], block === undefined ? handler.body : undefined, sf),
          lineAt(sf, node),
        );
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return { catches, dotcatches, sites: hits };
}

function readBaseline() {
  try {
    const parsed = JSON.parse(readFileSync(BASELINE, 'utf8'));
    if (parsed?.version !== 1 || typeof parsed.entries !== 'object' || parsed.entries === null) return {};
    return parsed.entries;
  } catch (error) {
    console.error(
      `⚠️  读不到 .swallow-baseline.json（${messageOf(error)}）：先按空基线算`,
    );
    return {};
  }
}

function writeBaseline(sites) {
  const entries = {};
  for (const site of sites) {
    const key = keyOf(site);
    entries[key] = (entries[key] ?? 0) + 1;
  }
  const sorted = Object.fromEntries(Object.entries(entries).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(
    BASELINE,
    `${JSON.stringify({ version: 1, generatedBy: 'scripts/check-swallow.mjs', entries: sorted }, null, 2)}\n`,
  );
  return Object.keys(sorted).length;
}

function main() {
  const files = sourceFiles();
  let catches = 0;
  let dotcatches = 0;
  const sites = [];
  for (const file of files) {
    const read = scan(file);
    catches += read.catches;
    dotcatches += read.dotcatches;
    sites.push(...read.sites);
  }
  if (process.argv.includes('--report')) {
    for (const site of sites) console.log(`${site.file}:${site.line}\t${site.kind}/${site.bucket}\t${site.shape.slice(0, 160)}`);
    return 0;
  }
  if (process.argv.includes('--accept')) {
    const keys = writeBaseline(sites);
    console.log(`✔ 基线已重写：.swallow-baseline.json（${keys} 个键 / ${sites.length} 处静默处理；和代码一起提交）`);
    return 0;
  }
  const baseline = readBaseline();
  const known = Object.values(baseline).reduce((sum, one) => sum + one, 0);
  const fresh = surplus(sites, baseline);
  const buckets = new Map();
  const byFile = new Map();
  for (const site of sites) {
    buckets.set(site.bucket, (buckets.get(site.bucket) ?? 0) + 1);
    byFile.set(site.file, (byFile.get(site.file) ?? 0) + 1);
  }
  console.log(
    `静默处理：${sites.length} 处（catch ${catches} / .catch ${dotcatches}）；基线 ${known} 处（按 文件 × 形态 计数）`,
  );
  const parts = BUCKET_ORDER.filter((one) => buckets.has(one)).map((one) => `${one} ${buckets.get(one)}`);
  if (parts.length > 0) console.log(`  形态：${parts.join(' · ')}`);
  for (const [file, count] of [...byFile.entries()].sort((a, b) => b[1] - a[1]).slice(0, TOP_LIMIT)) {
    console.log(`  · ${file}：${count}`);
  }
  if (fresh.length > 0) {
    console.log(`  ${fresh.length} 处不在基线里：`);
    for (const site of fresh.slice(0, LIST_LIMIT)) {
      console.log(`    ${site.file}:${site.line} [${site.kind}/${site.bucket}] ${site.shape.slice(0, 100)}`);
    }
    if (fresh.length > LIST_LIMIT) console.log(`    …还有 ${fresh.length - LIST_LIMIT} 处，跑 pnpm run swallow:report 看全量`);
  }
  if (process.argv.includes('--fail-on-new') && fresh.length > 0) {
    console.error(`✖ 新增 ${fresh.length} 处静默处理（不在基线里）：改掉它，或运行 pnpm run swallow:accept`);
    return 1;
  }
  console.log(
    process.argv.includes('--fail-on-new')
      ? '✔ 没有新增的静默处理'
      : '✔ 本次只报告，不判失败：存量在基线里，新增的看上面清单',
  );
  return 0;
}

process.exit(main());
