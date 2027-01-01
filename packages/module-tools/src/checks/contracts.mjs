import { verdictOf } from '../support/result.mjs';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readDeclaration } from '@dsh-workbench/shared/host-internal/unit';
import { discoverPackages, workspaceRootOf } from '../support/discover.mjs';
import { checkEnvOf } from '../support/check-context.mjs';
import { scopedPackages, scopeNote } from '../support/scope.mjs';
import {
  declarationContractOf,
  designContractOf,
  mountContractOf,
  shellIsolationOf,
  supplyIndexOf,
  unitIdsOf,
  writeToolContractOf,
} from './contracts-runners.mjs';

export { HEAD_BUDGETS } from '../support/approval-plan.mjs';

function barePackage(pkg) {
  return workspaceRootOf(pkg.dir) === pkg.dir && !existsSync(join(pkg.dir, 'node_modules'));
}

export async function run(options = {}) {
  const packages = discoverPackages({ root: process.cwd() });
  const targets = scopedPackages(packages, options.scope);
  const env = checkEnvOf(options.context);
  const known = new Set(packages.map((pkg) => pkg.manifest.name));
  const problems = [];
  const warnings = [];
  const unresolvedIn = new Set();
  const readOf = new Map();
  const supplyDeclarations = [];
  const probeNotes = [];
  const headlineNotes = [];
  let declared = 0;
  let modules = 0;

  const units = unitIdsOf(packages, options.scope);
  problems.push(...units.problems);
  const unitOwners = units.unitOwners;

  for (const pkg of packages) {
    if (pkg.manifest.dsh?.workbench === undefined) continue;
    const read = readDeclaration(pkg.manifest.name, pkg.manifest.dsh.workbench);
    readOf.set(pkg.manifest.name, read);
    if (read.manifest !== undefined) {
      supplyDeclarations.push({ id: read.manifest.id, needs: read.manifest.needs ?? [] });
    }
  }

  for (const pkg of targets) {
    const name = pkg.manifest.name;
    const dsh = pkg.manifest.dsh;
    const base = { known, packages, scope: options.scope, env };
    const declaration = declarationContractOf(pkg, base);
    problems.push(...declaration.problems);
    if (!declaration.declared) continue;
    declared += 1;
    if (!declaration.modules) continue;
    modules += 1;
    if (declaration.unresolved) unresolvedIn.add(pkg);
    const read = readOf.get(name) ?? readDeclaration(name, dsh.workbench);
    const mount = await mountContractOf(pkg, { ...base, read });
    problems.push(...mount.problems);
    warnings.push(...mount.warnings);
    const ctx = {
      ...base,
      read,
      probe: mount.probe,
      mounted: mount.mounted,
      mountError: mount.mountError,
      created: mount.created,
    };
    const design = designContractOf(pkg, ctx);
    problems.push(...design.problems);
    warnings.push(...design.warnings);
    const write = await writeToolContractOf(pkg, ctx);
    problems.push(...write.problems);
    warnings.push(...write.warnings);
    probeNotes.push(...write.probeNotes);
    headlineNotes.push(...write.headlineNotes);
    ctx.probe?.dispose();
  }

  const scoped = scopeNote(options.scope);
  const unitList = [...unitOwners]
    .filter(([, owners]) => options.scope === undefined || owners.some((one) => options.scope.has(one)))
    .map(([unit, owners]) => `${unit} ← ${owners.join(' / ')}`)
    .join(' · ');

  problems.push(...shellIsolationOf(packages, env).problems);
  problems.push(...supplyIndexOf(supplyDeclarations).problems);

  if (problems.length > 0) {
    const notes = [
      `${declared} 个带 dsh 声明的包，其中 ${modules} 个模块`,
      ...(scoped === '' ? [] : [scoped]),
      ...probeNotes,
      ...headlineNotes,
    ];

    const bare = [...unresolvedIn].filter(barePackage);
    if (bare.length > 0) {
      notes.push(
        `上述 ${bare.length} 个包处于**孤立**状态：上层没有 pnpm-workspace.yaml，自身也没有 node_modules —— ` +
          `那几条 inject/external 正是因为找不到任何同伴包，才无法解析到依赖图中。`,
      );
    }
    return verdictOf({ problems, notes: [...notes, ...warnings.map((one) => `（警告）${one}`)] });
  }

  return verdictOf({ notes: [
      `${declared} 个带 dsh 声明的包（${modules} 个模块）· bundle 落点存在 · ` +
        `inject/external 都能解析到依赖图 · 单元 id 唯一 · 面文件与 peer 均存在 · 各自带有接线自检`,
      ...(scoped === '' ? [] : [scoped]),
      '（测试不在此处运行：状态级内容在模块自己的 vitest 中 —— 请自行运行四个脚本）',
      `单元：${unitList}`,
      ...probeNotes,
      ...headlineNotes,
      ...warnings.map((one) => `（警告）${one}`),
    ] });
}
