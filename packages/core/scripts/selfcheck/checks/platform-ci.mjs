import { existsSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { messageOf } from '@dsh-workbench/shared/host-internal/guards';

import { REPO, read, walk } from '../lib.mjs';
import {
  OS,
  PLATFORM_TEST_RUNNER,
  SMOKE_INDEX,
  jobsOf,
  manifestFindingsOf,
  scanSource,
  scanTestText,
  smokeScriptFindings,
} from '../platform-ci-rules.mjs';

export { testsOfManifest } from '../platform-ci-rules.mjs';

const WORKFLOW_DIR = join(REPO, '.github', 'workflows');
const MANIFEST = join(REPO, 'packages', 'core', 'scripts', 'selfcheck', 'platform-landings.json');
const PACKAGES_DIR = join(REPO, 'packages');
const CODE_EXT = /\.(?:ts|tsx|mjs|cjs|js)$/;
const SKIP_STEM = /(?:-mock|\.d)\.ts$/;

const TITLE =
  '★ 平台差异只在登记落点：落点外扫描、落点 × OS 测试与 CI 腿对得上（新加平台分支要登记）';

function normal(path) {
  return path.split('\\').join('/');
}

function packageFiles(pkgDir) {
  try {
    return JSON.parse(read(join(pkgDir, 'package.json'))).files ?? [];
  } catch {
    return [];
  }
}

function shippedBy(pkgDir, rel) {
  return packageFiles(pkgDir).some((entry) => {
    const clean = String(entry).replace(/^\.\//u, '').replace(/\/+$/u, '');
    return rel === clean || rel.startsWith(`${clean}/`);
  });
}

function scanTargets() {
  const out = [];
  for (const name of readdirSync(PACKAGES_DIR, { withFileTypes: true })) {
    if (!name.isDirectory()) continue;
    const pkgDir = join(PACKAGES_DIR, name.name);
    const add = (dir, shippedOnly) => {
      if (!existsSync(dir)) return;
      for (const file of walk(dir)) {
        if (!CODE_EXT.test(file)) continue;
        const pkgRel = normal(relative(pkgDir, file));
        if (SKIP_STEM.test(pkgRel)) continue;
        if (shippedOnly && !shippedBy(pkgDir, pkgRel)) continue;
        out.push(file);
      }
    };
    add(join(pkgDir, 'src'), false);
    add(join(pkgDir, 'scripts'), true);
    add(join(pkgDir, 'bin'), true);
  }
  return out;
}

function hostFactTestFiles() {
  const out = [];
  for (const file of walk(PACKAGES_DIR, { withTests: true })) {
    if (!/\.test\.[cm]?[jt]sx?$/u.test(file)) continue;
    if (!scanTestText(read(file))) continue;
    out.push(normal(relative(REPO, file)));
  }
  return out.sort();
}

function platformSites() {
  const out = new Map();
  for (const file of scanTargets()) {
    const rel = normal(relative(REPO, file));
    if (/\/(?:__tests__|contract|fixtures?)\//u.test(rel)) continue;
    const os = scanSource(read(file), file);
    if (os !== undefined) out.set(rel, os);
  }
  return out;
}

function workflows() {
  const out = [];
  for (const name of readdirSync(WORKFLOW_DIR).sort()) {
    if (!/\.ya?ml$/u.test(name)) continue;
    out.push({ name, jobs: jobsOf(read(join(WORKFLOW_DIR, name))) });
  }
  return out;
}

function packageNameOf(testRel) {
  const dir = testRel.split('/')[1];
  try {
    return JSON.parse(read(join(PACKAGES_DIR, dir, 'package.json'))).name;
  } catch {
    return dir;
  }
}

function manifestFindings(sites, workflowsList) {
  let manifest;
  try {
    manifest = JSON.parse(read(MANIFEST));
  } catch (error) {
    return [`读不了清单 ${normal(relative(REPO, MANIFEST))}：${messageOf(error)}`];
  }
  return manifestFindingsOf(sites, workflowsList, {
    manifest,
    hasFile: (rel) => existsSync(join(REPO, rel)),
    hostFactTests: hostFactTestFiles(),
    pkgNameOf: packageNameOf,
  });
}

export const checks = [
  {
    title: TITLE,
    tags: ['win32'],
    run(_ctx, report) {
      const workflowsList = workflows();
      const sites = platformSites();
      const findings = [
        ...manifestFindings(sites, workflowsList),
        ...smokeScriptFindings(workflowsList, existsSync(join(REPO, SMOKE_INDEX))),
      ];
      const ok = findings.length === 0;
      report(
        TITLE,
        ok,
        ok
          ? `${sites.size} 个平台调用点都在登记表里；平台测试由 ${PLATFORM_TEST_RUNNER} 按登记表跑在 ${OS.join('/')} 腿上；宿主事实测试由 suites 兜住；冒烟脚本由 ${SMOKE_INDEX} 目录发现`
          : findings.join(' · '),
      );
    },
  },
];
