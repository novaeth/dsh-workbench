#!/usr/bin/env node

import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { publishablePackages, releasePackagesContent } from '../packages/shared/scripts/release-roster.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const GENERATED = join(ROOT, 'packages/shared/src/host/supply/release-packages.generated.ts');

function targetsOf(value, out) {
  if (typeof value === 'string') {
    if (value.startsWith('./') && !value.includes('*')) out.push(value.slice(2));
    return out;
  }
  if (value === null || typeof value !== 'object') return out;
  for (const item of Object.values(value)) targetsOf(item, out);
  return out;
}

function main() {
  const packages = publishablePackages(ROOT);
  const core = packages.find((pkg) => pkg.name === '@dsh-workbench/core');
  if (core === undefined) {
    console.error('❌ 找不到 packages/core/package.json');
    return 1;
  }
  const version = core.version;
  const problems = [];
  const generated = existsSync(GENERATED) ? readFileSync(GENERATED, 'utf8') : '';
  if (generated !== releasePackagesContent(ROOT)) {
    problems.push('release-packages.generated.ts 与工作区包清单不一致：跑 `node packages/shared/scripts/gen-release-packages.mjs` 重新生成');
  }
  for (const { name, dir, manifest } of packages) {
    if (basename(dir) !== name.split('/')[1]) problems.push(`${name}：目录名 ${basename(dir)} 与包名对不上`);
    if (manifest.version !== version) problems.push(`${name}：版本 ${String(manifest.version)} ≠ core 的 ${version}`);
    for (const rel of targetsOf(manifest.exports ?? {}, [])) {
      if (!existsSync(join(dir, rel))) problems.push(`${name}：exports 指向的 ${rel} 不在这棵树里（构建没跑？）`);
    }
  }
  if (problems.length > 0) {
    for (const one of problems) console.error(`❌ ${one}`);
    console.error(`❌ 发布包自检没过：${problems.length} 条（构建之后再看：pnpm -w run build）`);
    return 1;
  }
  console.log(`✅ 发布包自检过了：${packages.length} 个包 · 版本都是 ${version} · exports 指向的产物都在`);
  return 0;
}

process.exit(main());
