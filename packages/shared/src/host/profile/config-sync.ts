import { text } from '../../contract/guards.js';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { PostResource, RouteHandler } from '../runtime/http.js';
import type {
  ConfigSyncApplyReply,
  ConfigSyncProfile,
  ConfigSyncRouteReply,
  ConfigSyncRow,
  ConfigSyncSnapshot,
} from '../../contract/protocol/config-sync.js';
import { CONFIG_SYNC_RESOURCE } from '../../contract/protocol/config-sync.js';
import { writePatchFile } from '../patch/patch.js';
import { readPatchDocument, type PatchBlock } from '../patch/patch-document.js';
import { preferredProfileSource } from '../../lib/profile-source.js';

const COMMENT_LINE = /^[ \t]*#/;
const ISOLATION_IDS = new Set([
  'session-persistence-jsonl',
  'storage-json',
  'attachment-local',
  'sandbox-policy',
]);

export function normalizeBlock(body: string): string {
  return body
    .split('\n')
    .map((line) => line.replace(/\s+$/, ''))
    .filter((line) => line.trim() !== '' && !COMMENT_LINE.test(line))
    .join('\n');
}

function rewriteForTarget(body: string, self: string): string {
  if (self === '' || self === 'workbench') return body;
  return body.replace(/(dshHomePath\(\s*['"])workbench(?=[/'"])/g, `$1${self}`);
}

function syncable(block: PatchBlock): boolean {
  return !block.insert && !ISOLATION_IDS.has(block.id);
}

export function syncRows(
  source: readonly PatchBlock[],
  own: readonly PatchBlock[],
  missing: (block: PatchBlock) => readonly string[],
): ConfigSyncRow[] {
  const mine = new Map(own.map((block) => [block.key, block]));
  const rows: ConfigSyncRow[] = [];
  for (const block of source) {
    if (!syncable(block)) continue;
    const here = mine.get(block.key);
    if (here !== undefined && normalizeBlock(here.body) === normalizeBlock(block.body)) continue;
    rows.push({
      key: block.key,
      id: block.id,
      state: here === undefined ? 'new' : 'differs',
      body: block.body,
      ownBody: here === undefined ? null : here.body,
      missing: missing(block),
    });
  }
  return rows;
}

export function mergeBlocks(
  ownText: string,
  incoming: readonly PatchBlock[],
  overwrite: ReadonlySet<string>,
): { ok: true; text: string; written: string[]; skipped: string[] } | { ok: false; reason: string } {
  const read = readPatchDocument(ownText);
  if (!read.ok) return { ok: false, reason: read.reason };
  return read.document.mergeBlocks(incoming, overwrite);
}

export function readPatchBlocks(
  path: string,
): { ok: true; text: string; blocks: PatchBlock[] } | { ok: false; reason: string } {
  try {
    const text = readFileSync(path, 'utf8');
    const read = readPatchDocument(text);
    if (!read.ok) return { ok: false, reason: read.reason };
    const blocks = read.document.blocks().map(({ key, id, insert, body, names }) => ({ key, id, insert, body, names }));
    return { ok: true, text, blocks };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
}


export interface ConfigSyncDeps {
  readonly home: string;
  readonly self: string;
  readonly profileDir: string | null;
  readonly reconcile?: (() => Promise<boolean | void>) | undefined;
}

export function configSyncHandler(deps: ConfigSyncDeps): RouteHandler<ConfigSyncRouteReply> {
  return (search) => ({ ok: true, ...configSyncSnapshot(deps, search.get('source') ?? undefined) });
}

function profileDependencies(dir: string): ReadonlySet<string> {
  try {
    const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, unknown>;
    };
    return new Set(Object.keys(manifest.dependencies ?? {}));
  } catch {
    return new Set();
  }
}

function profileNames(profilesDir: string): readonly string[] {
  try {
    return readdirSync(profilesDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
      .map((entry) => entry.name)
      .filter((name) => existsSync(join(profilesDir, name, 'package.json')))
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

export function configSyncSnapshot(deps: ConfigSyncDeps, asked?: string): ConfigSyncSnapshot {
  const profilesDir = join(deps.home, 'profiles');
  const names = profileNames(profilesDir);
  const others = names.filter((name) => name !== deps.self);
  const base = {
    self: deps.self,
    home: deps.home,
  };
  if (deps.profileDir === null) {
    return {
      ...base,
      source: '',
      profiles: [],
      rows: [],
      emptyProviders: false,
      reason: '无法读取当前工作台配置目录',
    };
  }
  const own = readPatchBlocks(join(deps.profileDir, 'cordis.patch.yml'));
  const emptyProviders = own.ok && !own.blocks.some((block) => block.key.startsWith('id:llm-'));
  const ownBlocks = own.ok ? own.blocks : [];
  const profiles: ConfigSyncProfile[] = others.map((name) => {
    const read = readPatchBlocks(join(profilesDir, name, 'cordis.patch.yml'));
    const blocks = read.ok
      ? read.blocks
          .filter(syncable)
          .map((block) => ({ ...block, body: rewriteForTarget(block.body, deps.self) }))
      : [];
    return {
      name,
      readable: read.ok,
      candidates: read.ok ? syncRows(blocks, ownBlocks, () => []).length : 0,
    };
  });
  if (others.length === 0) {
    return {
      ...base,
      source: '',
      profiles,
      rows: [],
      emptyProviders,
      reason: '这台机器上只有当前这个 profile，没有可同步的来源',
    };
  }
  const source = others.includes(asked ?? '')
    ? (asked ?? '')
    : preferredProfileSource(others.map((name) => ({ name, current: false })));
  const sourceDir = join(profilesDir, source);
  const read = readPatchBlocks(join(sourceDir, 'cordis.patch.yml'));
  if (!read.ok) {
    return {
      ...base,
      source,
      profiles,
      rows: [],
      emptyProviders,
      reason: read.reason,
      unreadablePath: join(sourceDir, 'cordis.patch.yml'),
    };
  }
  if (!own.ok) {
    return {
      ...base,
      source,
      profiles,
      rows: [],
      emptyProviders,
      reason: own.reason,
      unreadablePath: join(deps.profileDir, 'cordis.patch.yml'),
    };
  }
  const declared = profileDependencies(sourceDir);
  const modulesDir = join(deps.profileDir, 'node_modules');
  const sourceBlocks = read.blocks
    .filter(syncable)
    .map((block) => ({ ...block, body: rewriteForTarget(block.body, deps.self) }));
  const rows = syncRows(sourceBlocks, own.blocks, (block) =>
    block.names.filter((name) => declared.has(name) && !existsSync(join(modulesDir, name))),
  );
  return { ...base, source, profiles, rows, emptyProviders };
}

export async function configSyncApply(
  deps: ConfigSyncDeps,
  payload: unknown,
): Promise<ConfigSyncApplyReply> {
  if (deps.profileDir === null) return { ok: false, text: '无法读取当前工作台配置目录，本次未做任何写入' };
  const body = typeof payload === 'object' && payload !== null ? (payload as Record<string, unknown>) : {};
  const source = text(body['source']);
  const keys = new Set(
    (Array.isArray(body['keys']) ? body['keys'] : []).map((item) => text(item)).filter((item) => item !== ''),
  );
  const overwrite = new Set(
    (Array.isArray(body['overwrite']) ? body['overwrite'] : []).map((item) => text(item)),
  );
  if (source === '' || keys.size === 0) {
    return { ok: false, text: '没说清从哪个 profile 同步哪几行' };
  }
  const profilesDir = join(deps.home, 'profiles');
  if (!profileNames(profilesDir).includes(source)) return { ok: false, text: `没有这个 profile：${source}` };
  if (source === deps.self) return { ok: false, text: '来源不能是工作台自己' };
  const sourceDir = join(profilesDir, source);
  const read = readPatchBlocks(join(sourceDir, 'cordis.patch.yml'));
  if (!read.ok) return { ok: false, text: `读不到 ${source} 的配置：${read.reason}` };
  const own = readPatchBlocks(join(deps.profileDir, 'cordis.patch.yml'));
  if (!own.ok) return { ok: false, text: `读不到工作台自己的配置：${own.reason}` };
  if (read.blocks.some((block) => block.insert && keys.has(block.key))) {
    return { ok: false, text: '插件行不同步：先把插件装到工作台这边，再同步它的设置' };
  }
  const picked = read.blocks
    .filter((block) => keys.has(block.key) && syncable(block))
    .map((block) => ({ ...block, body: rewriteForTarget(block.body, deps.self) }));
  if (picked.length === 0) {
    return { ok: false, text: '选中的行在来源里已经找不到了，重新读一遍再试' };
  }
  const merged = mergeBlocks(own.text, picked, overwrite);
  if (!merged.ok) return { ok: false, text: merged.reason };
  const patchPath = join(deps.profileDir, 'cordis.patch.yml');
  const patchChanged = merged.text !== own.text;
  try {
    if (patchChanged) writePatchFile(patchPath, merged.text);
  } catch (error) {
    return { ok: false, text: `写不进去：${error instanceof Error ? error.message : String(error)}` };
  }
  if (deps.reconcile === undefined) {
    return { ok: true, written: merged.written, skipped: merged.skipped, verified: false };
  }
  try {
    const verified = await deps.reconcile();
    if (verified === false) {
      return { ok: true, written: merged.written, skipped: merged.skipped, verified: false };
    }
  } catch (error) {
    if (patchChanged) {
      try {
        writePatchFile(patchPath, own.text);
      } catch {
        return { ok: false, text: `写进去了，但启动检查没通过：${error instanceof Error ? error.message : String(error)}。原来的设置没能恢复，手动检查一下` };
      }
    }
    try {
      await deps.reconcile();
    } catch {
      return { ok: false, text: `写进去了，但启动检查没通过：${error instanceof Error ? error.message : String(error)}。已恢复原来的设置` };
    }
    return { ok: false, text: `写进去了，但启动检查没通过：${error instanceof Error ? error.message : String(error)}。已恢复原来的设置` };
  }
  return { ok: true, written: merged.written, skipped: merged.skipped, verified: true };
}

export function configSyncAction(deps: ConfigSyncDeps): PostResource<ConfigSyncApplyReply> {
  return {
    resource: CONFIG_SYNC_RESOURCE,
    handle: (payload: unknown) => configSyncApply(deps, payload),
  };
}
