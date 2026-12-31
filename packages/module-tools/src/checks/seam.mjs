import { readFileSync } from 'node:fs';

import { posixRelativeOf } from '../support/files.mjs';
import { scopedModulePackages } from '../support/scope.mjs';
import { reachableFrom, sourceFactsOf } from '../support/source-facts.mjs';

export const title = '模块执行缝（写入域）';

const SERVICE_NAMES = ['shell', 'workbenchShell', 'seam'];

function firstIdentifier(facts, name) {
  return facts.identifiers.find((one) => one.name === name);
}

function firstServiceGet(facts) {
  return facts.callStrings.find(
    (one) => one.name === 'get' && one.receiver === 'ctx' && SERVICE_NAMES.includes(one.value),
  );
}

function firstImportOf(facts, names) {
  const imported = facts.imports.filter((one) => !one.typeOnly && names.includes(one.specifier));
  const required = facts.callStrings.filter((one) => one.name === 'require' && names.includes(one.value));
  return [...imported, ...required].sort((left, right) => left.line - right.line)[0];
}

const RAW_SEAM = [
  { find: (facts) => firstIdentifier(facts, 'runShell'), what: '用了原始 shell 的 runShell（导入或调用）' },
  { find: (facts) => firstIdentifier(facts, 'shellOf'), what: '用了原始 shell 的 shellOf（导入或调用）' },
  { find: (facts) => firstServiceGet(facts), what: '从工作台服务里取了原始执行缝' },
  { find: (facts) => firstImportOf(facts, ['node:child_process', 'child_process']), what: '直接引了 child_process' },
  { find: (facts) => firstImportOf(facts, ['execa']), what: '直接引了 execa（模块不得自行启动进程）' },
  { find: (facts) => facts.propertyStrings.find((one) => one.name === 'kind' && one.value === 'host'), what: '请求了宿主写入域（模块只有 unit / workspace 两档）' },
];

const SEAM_FIX =
  '模块启动子进程只通过门面：mount(deps) 中的 `deps.seam.run({ scope: "unit" | "workspace", command })`，' +
  '清单中用 `dsh.workbench.host.writes` 声明需要哪几档（写法见 `@dsh-workbench/core` 的 ' +
  '`skills/workbench-module-diy/WIRING.md`）';

const WRITE_SCOPES = ['unit', 'workspace'];

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function rawSeamProblemsOf(name, rel, text, facts = sourceFactsOf(text, rel)) {
  const problems = [];
  for (const entry of RAW_SEAM) {
    const hit = entry.find(facts);
    if (hit === undefined) continue;
    problems.push(`${name}: ${rel}:${hit.line} ${entry.what} —— ${SEAM_FIX}`);
  }
  return problems;
}

export function declaredWritesOf(workbench) {
  const host = isRecord(workbench) ? workbench.host : undefined;
  const writes = isRecord(host) ? host.writes : undefined;
  return new Set(Array.isArray(writes) ? writes.filter((scope) => WRITE_SCOPES.includes(scope)) : []);
}

export function declaredWritesProblemsOf(name, workbench) {
  const host = isRecord(workbench) ? workbench.host : undefined;
  if (!isRecord(host) || host.writes === undefined) return [];
  const writes = host.writes;
  if (!Array.isArray(writes)) {
    return [
      `${name}: dsh.workbench.host.writes 应为写入域列表（"unit" / "workspace"），` +
        `现在是 ${JSON.stringify(writes)}`,
    ];
  }
  const outside = writes.filter((scope) => !WRITE_SCOPES.includes(scope));
  if (outside.length === 0) return [];
  return [
    `${name}: dsh.workbench.host.writes 里有不认的写入域 ` +
      `${outside.map((scope) => JSON.stringify(scope)).join(' / ')} —— ` +
      '仅接受 "unit"（模块自己的数据目录，<运行时根>/units/<unit>）与 "workspace"（当前会话工作区）两档；' +
      '模块无法获取产品域与任意路径；不要写其他名称（不写 = 不提供执行缝门面）',
  ];
}

export function writesUseProblemsOf(name, rel, text, declared, facts = sourceFactsOf(text, rel)) {
  if (!facts.identifiers.some((one) => one.name === 'seam')) return [];
  const problems = [];
  const seen = new Set();
  for (const one of facts.propertyStrings) {
    if (one.name !== 'scope' || !WRITE_SCOPES.includes(one.value)) continue;
    if (seen.has(one.value) || declared.has(one.value)) continue;
    seen.add(one.value);
    problems.push(
      `${name}: ${rel}:${one.line} 请求了 ${one.value} 档，但清单 ` +
        `dsh.workbench.host.writes 没声明它 —— 工作台不会把门面交给这个模块（deps.seam 是 undefined）：` +
        `请在清单中补充 "writes": ["${one.value}"]，或不要请求这一档`,
    );
  }
  return problems;
}

export async function run(options = {}) {
  const modulePackages = scopedModulePackages(options);
  const problems = [];
  let scanned = 0;
  let scannedUnits = 0;
  let seamUnits = 0;

  for (const pkg of modulePackages) {
    const name = pkg.manifest.name;
    const workbench = pkg.manifest.dsh?.workbench;
    problems.push(...declaredWritesProblemsOf(name, workbench));
    const declared = declaredWritesOf(workbench);
    if (declared.size > 0) seamUnits += 1;
    const hostFace = pkg.manifest.dsh?.workbenchFaces?.host;
    if (typeof hostFace !== 'string') continue;
    const unit = typeof workbench?.unit === 'string' ? workbench.unit : '';
    scannedUnits += 1;
    for (const file of reachableFrom(pkg.dir, unit, hostFace)) {
      const text = readFileSync(file, 'utf8');
      const rel = posixRelativeOf(pkg.dir, file);
      const facts = sourceFactsOf(text, file);
      scanned += 1;
      problems.push(...rawSeamProblemsOf(name, rel, text, facts));
      problems.push(...writesUseProblemsOf(name, rel, text, declared, facts));
    }
  }

  if (modulePackages.length === 0) {
    return {
      status: 'skip',
      notes: ['没有模块包（没有声明 dsh.workbench 的包）—— 没有执行缝用法需要检查'],
      problems: [],
    };
  }
  if (problems.length > 0) return { status: 'fail', notes: [], problems };
  return {
    status: 'pass',
    notes: [
      `${modulePackages.length} 个模块包 · ${scannedUnits} 个宿主面 · ${scanned} 个宿主侧源文件 · ` +
        `${seamUnits} 个模块声明了写入域（不直接取原始 shell / 不直接使用 child_process；` +
        '请求的写入域均在清单中）',
    ],
    problems: [],
  };
}
