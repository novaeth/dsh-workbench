import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { join } from 'node:path';
import { ADAPTER_IMPL_PACKAGES } from '../../../scripts/arch/adapter-packages.mjs';
import { adapterImportFindingsOf } from '../../../scripts/arch/adapter-imports.mjs';

const root = join(import.meta.dirname, '..');
const packages = join(root, '..');
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const core = read(join(root, 'package.json'));
const meta = read(join(packages, 'adapters-default', 'package.json'));
const problems = [];
const walk = (dir) => existsSync(dir) ? readdirSync(dir).flatMap((entry) => { const full = join(dir, entry); return statSync(full).isDirectory() ? walk(full) : [full]; }) : [];

const shipped = core.workbench?.adapterSet;
if (typeof shipped !== 'string' || shipped.trim() === '') {
  problems.push('core 的 package.json 没写 workbench.adapterSet（外壳靠它知道默认装哪份集合）');
} else if (core.dependencies?.[shipped] === undefined) {
  problems.push(`workbench.adapterSet 指的 ${shipped} 不在 dependencies 里`);
}
if (core.dependencies?.['@dsh-workbench/adapters-default'] === undefined) problems.push('core 未依赖 adapters-default');
if (core.optionalDependencies?.['@dsh-workbench/adapters-default'] !== undefined) problems.push('core 把 adapters-default 放进了 optional');
if (core.peerDependencies?.['@dsh-workbench/adapters-default'] !== undefined) problems.push('core 把 adapters-default 放进了 peer');
for (const name of ADAPTER_IMPL_PACKAGES) {
  const pkgName = `@dsh-workbench/${name}`;
  const pkg = read(join(packages, name, 'package.json'));
  if (meta.dependencies?.[pkgName] === undefined) problems.push(`adapters-default 未依赖 ${pkgName}`);
  if (meta.optionalDependencies?.[pkgName] !== undefined) problems.push(`adapters-default 把 ${pkgName} 放进了 optional`);
  if (meta.peerDependencies?.[pkgName] !== undefined) problems.push(`adapters-default 把 ${pkgName} 放进了 peer`);
  if (pkg.peerDependencies?.['@dsh-workbench/core'] !== undefined) problems.push(`${pkgName} 不应声明 core peer（core 依赖它，会成环）`);
  const entry = pkg.exports?.['.']?.default;
  if (typeof entry !== 'string' || !existsSync(join(packages, name, entry))) problems.push(`${pkgName} 的出货入口不存在：${String(entry)}`);
  for (const file of walk(join(packages, name, 'dist'))) {
    const rel = file.slice(join(packages, name, 'dist').length);
    if (/\.test\.|__tests__|fixture|mock|testing|fake/i.test(rel)) problems.push(`${pkgName} 的 dist 里混入测试/夹具：${rel}`);
  }
}
for (const finding of adapterImportFindingsOf()) {
  const where = finding.file
    .replace(/^packages\/core\/src\//, 'core/')
    .replace(/^packages\/shared\/src\//, 'shared/')
    .replace(/^packages\/module-tools\/src\//, 'module-tools/');
  problems.push(`${where} 点名了具体适配器包；默认集合写在 package.json 的 workbench.adapterSet 里，代码只认协议`);
}

const metaNames = Object.keys(meta.dependencies ?? {}).filter((one) => one.startsWith('@dsh-workbench/adapter-')).sort();
const expectedNames = ADAPTER_IMPL_PACKAGES.map((one) => `@dsh-workbench/${one}`).sort();
if (!isDeepStrictEqual(metaNames, expectedNames)) problems.push(`adapters-default 依赖不是四个实现包：${metaNames.join(', ')}`);

if (problems.length > 0) {
  console.error(`✖ 默认适配器包图不对：\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`✔ 默认适配器包图：core → adapters-default → ${ADAPTER_IMPL_PACKAGES.join(' / ')}（全是 dependencies）`);
