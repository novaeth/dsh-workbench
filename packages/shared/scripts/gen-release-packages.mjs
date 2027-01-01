import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REPO_ROOT, publishablePackages, releasePackagesContent } from './release-roster.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SHARED = join(HERE, '..');
const OUTPUT = join(SHARED, 'src', 'host', 'supply', 'release-packages.generated.ts');

const packages = publishablePackages(REPO_ROOT);
const names = packages.map((pkg) => pkg.name);
const selfUpdate = packages.filter((pkg) => pkg.selfUpdate).length;
const content = releasePackagesContent(REPO_ROOT);

const current = existsSync(OUTPUT) ? readFileSync(OUTPUT, 'utf8') : '';

if (process.argv.includes('--check')) {
  if (current !== content) {
    console.error(`✖ ${relative(REPO_ROOT, OUTPUT)} 与工作区包清单不一致`);
    console.error('  跑 `node packages/shared/scripts/gen-release-packages.mjs` 重新生成，再看一眼 diff。');
    process.exit(1);
  }
  console.log(`✔ 发布包清单与工作区一致（发布 ${names.length} 个 · 自更新 ${selfUpdate} 个）`);
} else if (current === content) {
  console.log(`✔ 发布包清单无变化（发布 ${names.length} 个 · 自更新 ${selfUpdate} 个）`);
} else {
  writeFileSync(OUTPUT, content, 'utf8');
  console.log(`✔ 写入 ${relative(REPO_ROOT, OUTPUT)}：${names.join('、')}`);
}
