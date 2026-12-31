#!/usr/bin/env node

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { writeTextFile } from '@dsh-workbench/shared/host-internal/runtime';
import {
  DATA_ROOT_IDS,
  OWN_ROOT,
  STALE_SANDBOX,
  dataRootActionOf,
  inspectionOf,
  mergeWorkspaceDecisionOf,
  repairOrderOf,
  stripIsolationHeader,
  withoutBlocksOf,
} from './data-root-rules.mjs';

function envText(name, fallback) {
  return process.env[name]?.trim() || fallback;
}

const HOME = envText('DSH_HOME', join(homedir(), '.dsh'));
const PROFILE = envText('WORKBENCH_PROFILE', 'workbench');
const PROFILE_DIR = join(HOME, 'profiles', PROFILE);
const RUNTIME_ROOT = envText('DSH_WORKBENCH_HOME', join(HOME, PROFILE));
const PATCH_PATH = join(PROFILE_DIR, 'cordis.patch.yml');
const MARKER = join(RUNTIME_ROOT, '.data-root-shared');

function say(message) {
  process.stdout.write(`→ ${message}\n`);
}

function warn(message) {
  process.stderr.write(`dsh-workbench: ${message}\n`);
}

function readText(file) {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function mergeTree(from, to, skip = new Set()) {
  let stat;
  try {
    stat = statSync(from);
  } catch {
    return 0;
  }
  if (!stat.isDirectory()) return 0;
  mkdirSync(to, { recursive: true });
  let count = 0;
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    if (entry.name === '.DS_Store' || skip.has(entry.name)) continue;
    const source = join(from, entry.name);
    const target = join(to, entry.name);
    if (entry.isDirectory()) {
      count += mergeTree(source, target);
    } else if (entry.isFile() && !existsSync(target)) {
      copyFileSync(source, target);
      count += 1;
    }
  }
  return count;
}

function repairTarget(targetFile) {
  let target;
  try {
    target = JSON.parse(readFileSync(targetFile, 'utf8'));
  } catch {
    return false;
  }
  const order = repairOrderOf(target);
  if (order === null) return false;
  target.global = { ...target.global, workspaceIds: order };
  writeTextFile(targetFile, `${JSON.stringify(target, null, 2)}\n`);
  say(`项目顺序里有对不上的条目，已按实际项目重排（${targetFile}）。`);
  return true;
}

function mergeWorkspaceList(sourceFile, targetFile) {
  let source;
  try {
    source = JSON.parse(readFileSync(sourceFile, 'utf8'));
  } catch {
    return 0;
  }
  if (source?.unit?.name !== 'workspace') return 0;
  if (!existsSync(targetFile)) {
    mkdirSync(dirname(targetFile), { recursive: true });
    copyFileSync(sourceFile, targetFile);
    return 1;
  }
  let target;
  try {
    target = JSON.parse(readFileSync(targetFile, 'utf8'));
  } catch {
    warn(`${targetFile} 读不出来，这次没并项目列表，下次启动再试。`);
    return null;
  }
  if (target?.unit?.name !== 'workspace') return 0;
  const decision = mergeWorkspaceDecisionOf(source, target, randomUUID);
  if (decision.aborted) {
    warn(`${targetFile} 里有一次没做完的项目操作，这次先不并项目列表，下次启动再试。`);
    return null;
  }
  target.tables = { ...(target.tables ?? {}), workspaces: decision.workspaces };
  target.global = {
    ...(target.global ?? {}),
    workspaceIds: decision.workspaceIds,
    archivedSessionIds: decision.archived,
    pinnedSessionIds: decision.pinned,
  };
  if (decision.defaultWorkspaceId === undefined) delete target.global.defaultWorkspaceId;
  else target.global.defaultWorkspaceId = decision.defaultWorkspaceId;
  writeTextFile(targetFile, `${JSON.stringify(target, null, 2)}\n`);
  return decision.added;
}

function hasEntries(dir) {
  try {
    return readdirSync(dir).some((name) => name !== '.DS_Store');
  } catch {
    return false;
  }
}

function legacyDataExists() {
  if (resolve(RUNTIME_ROOT) === resolve(HOME)) return false;
  return (
    existsSync(join(RUNTIME_ROOT, 'storages', 'workspace.json')) ||
    hasEntries(join(RUNTIME_ROOT, 'sessions')) ||
    hasEntries(join(RUNTIME_ROOT, 'attachments'))
  );
}

function missingWorkspacePaths() {
  const sourceFile = join(RUNTIME_ROOT, 'storages', 'workspace.json');
  const targetFile = join(HOME, 'storages', 'workspace.json');
  if (!existsSync(sourceFile) || !existsSync(targetFile)) return [];
  let source;
  let target;
  try {
    source = JSON.parse(readFileSync(sourceFile, 'utf8'));
    target = JSON.parse(readFileSync(targetFile, 'utf8'));
  } catch {
    return [];
  }
  if (source?.unit?.name !== 'workspace' || target?.unit?.name !== 'workspace') return [];
  const have = new Set();
  for (const entry of Object.values(target.tables?.workspaces ?? {})) {
    if (typeof entry?.path === 'string') have.add(entry.path);
  }
  const missing = [];
  for (const entry of Object.values(source.tables?.workspaces ?? {})) {
    if (typeof entry?.path !== 'string' || have.has(entry.path)) continue;
    missing.push(typeof entry.title === 'string' && entry.title !== '' ? entry.title : entry.path);
  }
  return missing;
}

function mergeDataRoot() {
  if (resolve(RUNTIME_ROOT) === resolve(HOME)) return { added: 0, files: 0 };
  const targetWorkspace = join(HOME, 'storages', 'workspace.json');
  const sourceStorages = join(RUNTIME_ROOT, 'storages');
  let added;
  let files = 0;
  try {
    added = mergeWorkspaceList(join(sourceStorages, 'workspace.json'), targetWorkspace);
    if (added === null) return null;
    files += mergeTree(join(RUNTIME_ROOT, 'sessions'), join(HOME, 'sessions'));
    files += mergeTree(join(RUNTIME_ROOT, 'attachments'), join(HOME, 'attachments'));
    files += mergeTree(sourceStorages, join(HOME, 'storages'), new Set(['workspace.json']));
  } catch (error) {
    warn(`并回 ${HOME} 时出错：${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
  repairTarget(targetWorkspace);
  return { added, files };
}

function writeMarker() {
  writeTextFile(MARKER, `${JSON.stringify({ at: new Date().toISOString(), from: RUNTIME_ROOT, to: HOME }, null, 2)}\n`);
}

function inspectProfile() {
  const patch = readText(PATCH_PATH);
  if (patch === null) return null;
  const state = inspectionOf(patch);
  if (state.broken) warn(state.reason);
  return { patch, ...state };
}

function withoutBlocks(text, predicate) {
  const result = withoutBlocksOf(text, predicate);
  if (!result.ok) {
    warn(result.reason);
    return result.text;
  }
  return result.text;
}

function customRootMessage(state) {
  return `${PROFILE} 的会话 / 存储根是你自己改过的（${state.custom.map((block) => block.id).join(' / ')}）—— 这次不动它，也不并数据。`;
}

function applySharedConfig(state) {
  if (state.custom.length > 0) {
    warn(customRootMessage(state));
    return false;
  }
  let patch = state.patch;
  if (state.ours.length > 0) {
    const first = Math.min(...state.ours.map((block) => block.from));
    patch = stripIsolationHeader(patch, first);
    patch = withoutBlocks(patch, (block) => DATA_ROOT_IDS.has(block.id) && OWN_ROOT.test(block.body));
    writeTextFile(PATCH_PATH, patch);
    say(`数据根改回共用：从 ${PROFILE} 的 profile 里去掉 ${state.ours.map((block) => block.id).join(' / ')}。`);
  }
  if (state.sandbox.length > 0) {
    patch = withoutBlocks(patch, (block) => block.id === 'sandbox-policy' && STALE_SANDBOX.test(block.body));
    writeTextFile(PATCH_PATH, patch);
    say(`可写根改由工作台自己声明：从 ${PROFILE} 的 profile 里去掉 sandbox-policy 那一行。`);
  }
  repairTarget(join(HOME, 'storages', 'workspace.json'));
  return true;
}

function migrate(action, state) {
  if (action.outcome === 'no-patch') {
    warn(`找不到 ${PATCH_PATH}，先运行 dsh-workbench setup。`);
    return 1;
  }
  if (action.outcome === 'broken-patch') return 1;
  if (action.outcome === 'custom-root') {
    warn(customRootMessage(state));
    return 1;
  }
  if (action.outcome === 'no-legacy') {
    applySharedConfig(state);
    say(`没有发现 ${RUNTIME_ROOT} 里的旧数据，数据根已经是共用的。`);
    return 0;
  }
  if (action.outcome === 'already-migrated-missing') {
    say(`已经迁过一次；旧目录里还有 ${action.missing.length} 个项目不在共用根：${action.missing.join('、')}。要补并加 --force（这次 profile 保持原样）。`);
    return 0;
  }
  if (action.outcome === 'already-migrated') {
    applySharedConfig(state);
    say('已经迁过一次；要再并一次加 --force。');
    return 0;
  }
  warn('迁移前先退出所有 dsh（:3080 / :3081）；否则正在运行的实例可能覆盖刚并好的数据。');
  const result = mergeDataRoot();
  if (result === null) {
    warn('这次没有迁移；profile 和旧数据都保持原样。');
    return 1;
  }
  writeMarker();
  applySharedConfig(state);
  say(`迁移完成：新增 ${result.added} 个项目，补了 ${result.files} 个文件；旧目录保留。`);
  return 0;
}

function configureDefault(action, state) {
  if (action.outcome === 'none') return;
  if (action.outcome === 'custom-root') {
    warn(customRootMessage(state));
    return;
  }
  if (action.outcome === 'legacy-data') {
    warn(`检测到 ${RUNTIME_ROOT} 里还有旧会话 / 项目 / 附件，这次没有自动并。`);
    warn('要切到共用数据根，先退出所有 dsh，再运行: dsh-workbench migrate');
    return;
  }
  applySharedConfig(state);
}

const argv = process.argv.slice(2);
const MIGRATE = argv.includes('--migrate') || argv.includes('migrate');
const FORCE = argv.includes('--force');
const profileManifest = join(PROFILE_DIR, 'package.json');
if (!existsSync(profileManifest)) process.exit(0);

const state = inspectProfile();
const legacyData = legacyDataExists();
const markerExists = existsSync(MARKER);
const missingProjects =
  MIGRATE && state !== null && !state.broken && state.custom.length === 0 && legacyData && markerExists && !FORCE
    ? missingWorkspacePaths()
    : [];
const action = dataRootActionOf({
  argv,
  profileExists: true,
  markerExists,
  patch: state,
  legacyData,
  missingProjects,
});
if (action.kind === 'migrate') process.exit(migrate(action, state));
configureDefault(action, state);
