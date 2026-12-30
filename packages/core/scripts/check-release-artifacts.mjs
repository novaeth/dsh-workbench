#!/usr/bin/env node

import { execaSync } from 'execa';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { alwaysShippedGaps, auditTree, looksLikeDevBuild } from './release-artifact-rules.mjs';

const PKG_ROOT = fileURLToPath(new URL('..', import.meta.url));

const SPEC_HINT = '内部设计记录';

const toPosix = (rel) => rel.split(sep).join('/');

function walkFiles(rootDir, prefix = '') {
  const out = [];
  for (const entry of readdirSync(rootDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const rel = prefix === '' ? entry.name : posix.join(prefix, entry.name);
    const full = join(rootDir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full, rel));
    else out.push(rel);
  }
  return out;
}

function collectAudited(rootDir) {
  const audited = [];
  if (existsSync(join(rootDir, 'client.js'))) audited.push('client.js');
  if (existsSync(join(rootDir, 'dist'))) audited.push(...walkFiles(join(rootDir, 'dist'), 'dist'));
  return audited;
}

function readShippedEntries() {
  const pkg = JSON.parse(readFileSync(join(PKG_ROOT, 'package.json'), 'utf8'));
  return (pkg.files ?? []).map(toPosix);
}

function expandFrom(rootDir, entries) {
  const out = [];
  for (const entry of entries) {
    const abs = join(rootDir, entry);
    if (!existsSync(abs)) continue;
    if (statSync(abs).isDirectory()) out.push(...walkFiles(abs, entry));
    else out.push(entry);
  }
  return out;
}

const ALWAYS_SHIPPED_NAME = /^(?:package\.json|README(?:\..*)?|LICEN[CS]E(?:\..*)?|NOTICE(?:\..*)?)$/i;
function npmAlwaysShipped(rootDir) {
  return readdirSync(rootDir)
    .filter((entry) => ALWAYS_SHIPPED_NAME.test(entry) && statSync(join(rootDir, entry)).isFile())
    .sort();
}

function readTreeTexts(rootDir, files) {
  const texts = new Map();
  for (const rel of files) {
    try {
      texts.set(rel, readFileSync(join(rootDir, rel)).toString('utf8'));
    } catch {
      continue;
    }
  }
  return texts;
}

function treeOf(rootDir, files) {
  const texts = readTreeTexts(rootDir, files);
  return { files, readText: (rel) => texts.get(rel) };
}

const DEV_BUILD_HINT = [
  'ℹ️ 包内现在是**开发档**：client.js / dist/client/* 里带着夹具，而发布构建的产物不可能有它们',
  '   （`WB_RELEASE=1` 不注册那条构建期注入，`src/dev/**` 连 import 图都进不去），宿主产物是干净的 —— 夹具纯客户端。',
  '   所以这条红不是"产物脏"，先看你是哪种情况：',
  '   ① 正在发版：发布构建没写进包内 —— `WB_STAGE_DIR` 被带进了环境？用了 `--skip-build`？还是被',
  '      `pnpm run dev` 的 watcher 覆盖了？先停掉 watcher / 别带 `WB_STAGE_DIR` 再发；发版脚本那边',
  '      会另给更准的话（它会分辨"构建出来就脏"与"构建之后被别的进程改过"）。',
  '   ② 只是想自查：`--shipped` 扫的就是包内那份，它的前置条件是**刚跑过发布构建**（`WB_RELEASE=1`）；',
  '      在开发树上它本来就红。自查请用默认档：`node scripts/check-release-artifacts.mjs`',
  '      —— 它把发布构建建到临时根，不碰你的开发产物。',
].join('\n');

function snapshotPackageProducts() {
  const snapshot = new Map();
  for (const rel of collectAudited(PKG_ROOT)) {
    const full = join(PKG_ROOT, rel);
    snapshot.set(rel, `${statSync(full).size}:${createHash('sha256').update(readFileSync(full)).digest('hex')}`);
  }
  return snapshot;
}

function diffSnapshot(before, after) {
  const changed = [];
  for (const [rel, hash] of after) {
    if (before.get(rel) !== hash) changed.push(rel);
  }
  for (const rel of before.keys()) {
    if (!after.has(rel)) changed.push(`${rel}（消失）`);
  }
  return changed;
}

function report(findings) {
  if (findings.length === 0) return false;
  const m1 = findings.filter((one) => one.check === 'M1');
  const m2 = findings.filter((one) => one.check === 'M2');
  const m3 = findings.filter((one) => one.check === 'M3');
  const brief = (list) => {
    const files = list.slice(0, 12).map((one) => one.file);
    return files.join('、') + (list.length > files.length ? ` …还有 ${list.length - files.length} 条` : '');
  };
  if (m1.length > 0) {
    console.error(
      `❌ 发布产物里有夹具（${brief(m1)}；命中标记：${[...new Set(m1.flatMap((one) => one.markers))].join('、')}）` +
        ` —— 夹具只许在开发构建里，见 ${SPEC_HINT}`,
    );
  }
  if (m2.length > 0) {
    console.error(`❌ 发布产物里有夹具文件（${brief(m2)}）—— 夹具只许在开发构建里，见 ${SPEC_HINT}`);
  }
  if (m3.length > 0) {
    console.error(
      `❌ 出货清单对不上（${m3.map((one) => `${one.file}：${one.reason}`).slice(0, 12).join('、')}` +
        `${m3.length > 12 ? ` …还有 ${m3.length - 12} 条` : ''}）` +
        '—— 要么把落点加进本判据的审计范围，要么在 NON_PRODUCT_DIRS / 扩展名那一档里认它是非产物',
    );
  }
  return true;
}

function runNode(script, env) {
  execaSync(process.execPath, [join(PKG_ROOT, script)], { cwd: PKG_ROOT, stdio: 'inherit', env });
}

function typesBuildHonoursStaging() {
  return readFileSync(join(PKG_ROOT, 'scripts/build-types.mjs'), 'utf8').includes('WB_STAGE_DIR');
}

function gateMode() {
  if (!typesBuildHonoursStaging()) {
    console.error(
      '❌ scripts/build-types.mjs 还没认 WB_STAGE_DIR（或这条支持被改回去了）：跑它会就地改写' +
        ' packages/core/dist/types，而判据自己不许碰包内产物。先给它接上暂存根；' +
        '现在只跑得动 --shipped。',
    );
    return 1;
  }

  const stage = mkdtempSync(join(tmpdir(), 'wb-release-artifacts-'));
  const env = { ...process.env, WB_RELEASE: '1', WB_STAGE_DIR: stage };
  const entries = readShippedEntries();
  const before = snapshotPackageProducts();

  try {
    runNode('scripts/build.mjs', env);
    runNode('scripts/build-types.mjs', env);
  } catch {
    console.error(`❌ 发布构建失败（临时根留着给人看：${stage}）`);
    return 1;
  }

  const touched = diffSnapshot(before, snapshotPackageProducts());
  if (touched.length > 0) {
    console.error(
      `❌ 判据自己碰了包内产物（${touched.slice(0, 8).join('、')}${touched.length > 8 ? ' …' : ''}）` +
        ' —— 暂存构建漏了哪条路？（若是 dev watcher 同时在重建，也会命中这条；先停掉它再跑）',
    );
    console.error(`   临时根留着给人看：${stage}`);
    return 1;
  }

  const audited = collectAudited(stage);

  const findings = auditTree({ entries, ...treeOf(stage, audited) });
  if (report(findings)) {
    console.error(`   临时根留着给人看：${stage}`);
    return 1;
  }
  rmSync(stage, { recursive: true, force: true });
  console.log(
    `✅ 发布产物判据过了：${audited.length} 份产物（零夹具内容标记 / 零夹具文件名 / ` +
      `${entries.length} 项出货清单对得上）；包内 client.js 与 dist/** 一个字节都没动`,
  );
  return 0;
}

function shippedMode() {
  if (!existsSync(join(PKG_ROOT, 'client.js')) || !existsSync(join(PKG_ROOT, 'dist'))) {
    console.error('❌ 包内没有构建产物：发布前先跑 `WB_RELEASE=1 node scripts/build.mjs && node scripts/build-types.mjs`');
    return 1;
  }
  const entries = readShippedEntries();
  const always = npmAlwaysShipped(PKG_ROOT);

  const shipped = [...new Set([...expandFrom(PKG_ROOT, entries), ...always])];

  const gaps = alwaysShippedGaps(always, shipped);
  if (gaps.length > 0) {
    console.error(
      `❌ 扫描集漏了 npm 恒发的 ${gaps.join('、')}：\`files\` ≠ tarball 实际内容，` +
        '恒发的那几份必须显式并进扫描集（见 npmAlwaysShipped 那段注释）',
    );
    return 1;
  }

  const tree = treeOf(PKG_ROOT, shipped);
  const findings = auditTree({ entries, ...tree });

  if (report(findings)) {
    const m1Files = findings.filter((one) => one.check === 'M1').map((one) => one.file);
    if (looksLikeDevBuild({ ...tree, m1Files })) console.error(`\n${DEV_BUILD_HINT}`);
    return 1;
  }
  console.log(
    `✅ 出货集干净：${shipped.length} 份出货文件（含 npm 恒发的 ${always.join('、')}）、` +
      `${collectAudited(PKG_ROOT).length} 份构建产物，零夹具`,
  );
  return 0;
}

const args = process.argv.slice(2);
const unknown = args.filter((one) => one !== '--shipped');
if (unknown.length > 0) {
  console.error(`用法：node scripts/check-release-artifacts.mjs [--shipped]（不认识：${unknown.join(' ')}）`);
  process.exit(1);
}

process.exit(args.includes('--shipped') ? shippedMode() : gateMode());
