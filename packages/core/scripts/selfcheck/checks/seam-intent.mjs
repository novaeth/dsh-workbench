import { existsSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { REPO, SHARED_SRC, SRC, read, walk } from '../lib.mjs';

const RAW_TITLE = '★ 执行缝只有一条路';
const INTENT_TITLE = '★ 每次执行缝调用都声明写入域';
const SWALLOW_TITLE = '★ 沙箱拒绝不被吞';
const ROOT_TITLE = '★ 产品数据根只有一份算法';
const EXEC_TITLE = '★ 起进程只有一个入口';
const HOST_TITLE = '★ 宿主能力只在宿主接线里打开';
const WRITE_TITLE = '★ 宿主文件写只有一个入口';
const TIME_TITLE = '★ 宿主时间只从 time.ts 取';
const ENV_TITLE = '★ 受控 env 只在 env-policy 里组装';
const PATCH_TITLE = '★ patch 解析只有一份';

const ADAPTERS = [
  'adapter-runtime',
  'adapter-probe',
  'adapter-supply',
  'adapters-default',
  'adapters-chrome-mcp',
].map((name) => join(REPO, 'packages', name, 'src'));

const SEAM_OWN = ['packages/shared/src/host/shell/shell.ts', 'packages/shared/src/host/seam/run.ts'];
const ROOT_OWN = ['packages/shared/src/host/data/data-root.ts'];

const rel = (file) => relative(REPO, file).split('\\').join('/');
const allowed = (file, prefixes) => prefixes.some((prefix) => rel(file) === prefix || rel(file).startsWith(prefix));

function hostFiles() {
  const roots = [SRC, SHARED_SRC, ...ADAPTERS];
  const out = [];
  for (const root of roots) {
    for (const file of walk(root)) {
      if (file.endsWith('.ts') || file.endsWith('.tsx')) out.push(file);
    }
  }
  return out;
}

function lineOf(source, index) {
  return source.slice(0, index).split('\n').length;
}

function braceText(source, open) {
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    const char = source[index];
    if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(open, index + 1);
    }
  }
  return source.slice(open);
}

const CALL = /\b([A-Za-z_$][\w$]*(?:\([^()]*\))?)\s*\.\s*(?:run|spawn|open)\(\s*\{/g;

function seamCalls(source) {
  const out = [];
  for (const match of source.matchAll(CALL)) {
    if (!/seam/i.test(match[1])) continue;
    const open = (match.index ?? 0) + match[0].length - 1;
    const text = braceText(source, open);
    out.push({ at: match.index ?? 0, text, tail: source.slice(open + text.length, open + text.length + 60) });
  }
  return out;
}

const RAW_SHELL_PATTERNS = [/\brunShell\s*\(/, /\bshellOf\s*\(/, /\bwithSandboxPolicy\s*\(/];

export function rawShellHits() {
  return scanHits(RAW_SHELL_PATTERNS, ownSkip(SEAM_OWN));
}

export function intentHits() {
  const hits = [];
  for (const file of hostFiles()) {
    if (allowed(file, ['packages/shared/src/host/seam/'])) continue;
    const source = read(file);
    for (const call of seamCalls(source)) {
      if (!/\bintent\b/.test(call.text)) hits.push(`${rel(file)}:${String(lineOf(source, call.at))} 缺 intent`);
    }
  }
  return hits;
}

export function swallowHits() {
  const hits = [];
  for (const file of hostFiles()) {
    const source = read(file);
    for (const call of seamCalls(source)) {
      if (call.tail.includes('.catch(') && !/\bbestEffort\s*:\s*true/.test(call.text)) {
        hits.push(`${rel(file)}:${String(lineOf(source, call.at))} 吞掉拒绝`);
      }
    }
  }
  return hits;
}

const EXEC_OWN = ['packages/shared/src/host/seam/process.ts'];

export function execEntryHits() {
  return scanHits(
    [
      /^\s*import[^\n]*from\s+['"]execa['"]/m,
      /^\s*import[^\n]*from\s+['"]node:child_process['"]/m,
      /require\s*\(\s*['"]node:child_process['"]\s*\)/,
      /\bexeca(?:Sync)?\s*\(/,
    ],
    ownSkip(EXEC_OWN),
  );
}

const WRITE_ENTRY = 'packages/shared/src/host/runtime/fs/fs-write.ts';
const WRITE_CALL_OWN = [
  'packages/adapter-probe/src/self-update-node-script.ts',
  'packages/shared/src/host/supply/install/lib-capabilities.ts',
];

const TIME_ENTRY = 'packages/shared/src/host/runtime/time.ts';

const HOST_SIDE = [
  'packages/shared/src/host/',
  'packages/core/src/shared/api/host/',
  'packages/core/src/kernel/host/',
  'packages/core/src/app/host/',
];

const HOST_MODEL = /^packages\/core\/src\/modules\/[^/]+\/model\//;

function hostSide(rel) {
  return (
    HOST_SIDE.some((prefix) => rel.startsWith(prefix)) ||
    HOST_MODEL.test(rel) ||
    rel.startsWith('packages/adapter-') ||
    rel.startsWith('packages/adapters-')
  );
}

const ENV_ENTRY = 'packages/shared/src/host/platform/integration/env-policy.ts';
const ENV_OWN = ['packages/adapter-probe/src/toolchain/runtime-seed.ts'];

const PATCH_PARSE_OWN = [
  'packages/shared/src/host/patch/patch-blocks.ts',
  'packages/shared/src/host/patch/patch-document.ts',
];

const READ_JSON_OWN = ['packages/shared/src/host/runtime/fs/read-json.ts'];

const PATCH_SCRIPT_OWN = [
  'packages/core/scripts/share-data-root.mjs',
  'packages/core/scripts/clone-profile.mjs',
  'packages/core/scripts/seed-profile.sh',
];

const PATCH_SCRIPT_PARSE = /(function (parseBlocks|patchBlocks|spannedBlocks)\(|interface PatchBlock\b)/;

function patchScriptFiles() {
  const roots = [join(REPO, 'packages/core/scripts'), join(REPO, 'scripts')];
  const out = [];
  for (const root of roots) {
    for (const file of walk(root)) {
      if (file.endsWith('.mjs') || file.endsWith('.js') || file.endsWith('.sh')) out.push(file);
    }
  }
  return out;
}

export function patchParseHits() {
  const hits = [];
  for (const file of hostFiles()) {
    const name = rel(file);
    if (!hostSide(name) || allowed(file, PATCH_PARSE_OWN)) continue;
    const source = read(file);
    const match = /(function patchBlocks\(|interface PatchBlock\b|function spannedBlocks\()/.exec(source);
    if (match !== null) hits.push(`${name}:${String(lineOf(source, match.index))}`);
  }
  for (const file of patchScriptFiles()) {
    const name = rel(file);
    if (name.startsWith('packages/core/scripts/selfcheck/')) continue;
    const source = read(file);
    const match = PATCH_SCRIPT_PARSE.exec(source);
    if (match !== null && source.includes('patch.yml')) hits.push(`${name}:${String(lineOf(source, match.index))}`);
  }
  for (const name of PATCH_SCRIPT_OWN) {
    const file = join(REPO, name);
    if (!existsSync(file)) continue;
    if (!patchDocumentImport(file)) hits.push(`${name}: 改 patch 不经过 shared 的 patch 文档`);
  }
  return hits;
}

function patchDocumentImport(file) {
  const source = read(file);
  if (source.includes('host-internal/plugin')) return true;
  for (const match of source.matchAll(/from\s+['"](\.\/[^'"]+)['"]/g)) {
    const target = join(dirname(file), match[1].replace(/^\.\//, ''));
    if (existsSync(target) && read(target).includes('host-internal/plugin')) return true;
  }
  return false;
}

const ownSkip = (own) => (file) => allowed(file, own);

const SCRIPT_HOME_ENV = /\bhomedir\s*\(|['"`]\.dsh['"`]|\bprocess\.env\.(?:DSH_WORKBENCH_HOME|DSH_HOME)\b|\bprocess\.env\[['"](?:DSH_WORKBENCH_HOME|DSH_HOME)['"]\]/;

const scriptFiles = () =>
  walk(join(REPO, 'packages'), { match: (name) => /\.(?:mjs|js|cjs)$/.test(name) })
    .map((file) => rel(file))
    .filter((name) => /^packages\/[^/]+\/(?:scripts|bin)\//.test(name) && !name.startsWith('packages/core/scripts/selfcheck/'));

export function scriptHomeHits() {
  const hits = [];
  for (const name of scriptFiles()) {
    const source = read(join(REPO, name));
    const match = SCRIPT_HOME_ENV.exec(source);
    if (match !== null) hits.push(`${name}:${String(lineOf(source, match.index))}`);
  }
  return hits;
}

export function readJsonHits() {
  return scanHits([/JSON\.parse\s*\(\s*(?:fs\.)?readFileSync\s*\(/], ownSkip(READ_JSON_OWN));
}

function scanHits(patterns, skip, hostOnly = false) {
  const hits = [];
  for (const file of hostFiles()) {
    const name = rel(file);
    if ((hostOnly && !hostSide(name)) || skip(file, name)) continue;
    const source = read(file);
    for (const pattern of patterns) {
      const match = pattern.exec(source);
      if (match !== null) hits.push(`${name}:${String(lineOf(source, match.index))}`);
    }
  }
  return hits;
}

function firstHostHit(skip, pattern) {
  return scanHits([pattern], skip, true);
}

export function envEntryHits() {
  return firstHostHit(
    (file, name) => name === ENV_ENTRY || allowed(file, ENV_OWN),
    /(npm_config_cache|NPM_CONFIG_USERCONFIG|npm_config_store_dir|GIT_TERMINAL_PROMPT|SSH_ASKPASS_REQUIRE)\s*[:=]/,
  );
}

const TIME_PAGE_SCRIPTS = [
  'packages/core/src/modules/panels/model/diy-record/diy-record-bar-scripts.ts',
  'packages/core/src/modules/panels/model/diy-record/diy-record-page-protocol.ts',
  'packages/core/src/modules/panels/model/diy-record/diy-record-scripts.ts',
  'packages/core/src/modules/panels/model/diy/diy-page-script-protocol.ts',
  'packages/shared/src/host/data/page-probe-script.ts',
];

export function timeEntryHitOf(name, source) {
  if (name === TIME_ENTRY || TIME_PAGE_SCRIPTS.includes(name) || !hostSide(name)) return undefined;
  const match = /\bDate\.now\s*\(|\bnew\s+Date\s*\(\s*\)/.exec(source);
  return match === null ? undefined : `${name}:${String(lineOf(source, match.index))}`;
}

export function timeEntryHits() {
  return hostFiles().flatMap((file) => {
    const hit = timeEntryHitOf(rel(file), read(file));
    return hit === undefined ? [] : [hit];
  });
}

export function writeEntryHits() {
  const hits = [];
  for (const file of hostFiles()) {
    if (allowed(file, [WRITE_ENTRY])) continue;
    const source = read(file);
    const importMatch = /^\s*import[^\n]*from\s+['"]write-file-atomic['"]/m.exec(source);
    if (importMatch !== null) hits.push(`${rel(file)}:${String(lineOf(source, importMatch.index))}`);
    if (allowed(file, WRITE_CALL_OWN)) continue;
    const callMatch = /\b(writeFileAtomic|writeFileSync|writeBytesFileSync)\b/.exec(source);
    if (callMatch !== null) hits.push(`${rel(file)}:${String(lineOf(source, callMatch.index))}`);
  }
  return hits;
}

export function hostCapabilityHits() {
  const allowHostFiles = ['packages/core/src/shared/api/host/workbench/workbench-seam.ts', 'packages/shared/src/host/seam/', 'packages/shared/src/testing/seam-fake.ts'];
  return scanHits([/\ballowHost\b/], ownSkip(allowHostFiles));
}

const ROOT_PATTERNS = [
  /(?:homePath|dshHomePath)\(\s*['"]workbench/,
  /join\(\s*dshHome\(\)\s*,\s*['"]workbench['"]/,
  /join\(\s*dshHome\s*,\s*['"]workbench['"]/,
];

export function productRootHits() {
  return scanHits(ROOT_PATTERNS, ownSkip(ROOT_OWN));
}

function reportOne(report, title, gaps, okText) {
  report(title, gaps.length === 0, gaps.length === 0 ? okText : gaps.slice(0, 6).join('、'));
}

const WIN32_TITLES = [
  RAW_TITLE,
  INTENT_TITLE,
  SWALLOW_TITLE,
  EXEC_TITLE,
  HOST_TITLE,
  WRITE_TITLE,
  ENV_TITLE,
];

function checkOf(title, probe, okText) {
  return {
    title,
    run(_ctx, report) {
      reportOne(report, title, probe(), okText);
    },
  };
}

export const checks = [
  checkOf(RAW_TITLE, rawShellHits, '底层执行缝只在执行缝模块内部'), checkOf(INTENT_TITLE, intentHits, '每次调用都带写入域'), checkOf(SWALLOW_TITLE, swallowHits, '拒绝都有去处'),
  checkOf(ROOT_TITLE, productRootHits, '产品域根只由 data-root 算'), checkOf(EXEC_TITLE, execEntryHits, 'run / spawn / open 是宿主侧唯一的起进程入口'), checkOf(HOST_TITLE, hostCapabilityHits, 'allowHost 只在宿主接线与执行缝内部出现'),
  checkOf(WRITE_TITLE, writeEntryHits, '原子写只走 fs-write 的 writeTextFile / writeJsonFile / writeBytesFile'), checkOf(TIME_TITLE, timeEntryHits, '宿主「现在几点」只走 time.ts 的 now() / nowIso()'),
  checkOf(ENV_TITLE, envEntryHits, '受控 env（寄 HOME/缓存、关交互提示、删键）只在 env-policy 里定义'), checkOf(PATCH_TITLE, patchParseHits, 'patch 解析只住在 shared 的 patch 文档，脚本也只许用'), checkOf('★ 包内脚本的家目录与工作台根也只走 shared data-root', scriptHomeHits, 'scripts / bin 里没有自己解析 home 或读 DSH_HOME 的副本'), checkOf('★ JSON 文件读取只有一份（JSON.parse(readFileSync) 走 shared read-json owner）', readJsonHits, 'JSON 文件读取只走 read-json.ts 的 readJsonValue / readJsonObject / readJsonAttempt'),
].map((check) => (WIN32_TITLES.includes(check.title) ? { ...check, tags: ['win32'] } : check));
