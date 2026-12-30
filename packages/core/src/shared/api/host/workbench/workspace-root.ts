import { messageOf } from '@dsh-workbench/shared/host-internal/base';
import { realpathSync } from 'node:fs';
import { dirname } from 'node:path';
import type {
  DshHostContext,
  DshWorkspaceRecord,
  DshWorkspaceRegistry,
  ToolRunContext,
} from '@dsh-workbench/shared/host-internal/base';
import {
  folderContainingPath,
  workspaceDirectoryRootOf,
  workspaceFoldersOf,
} from '@dsh-workbench/shared/host-internal/base';
import { sessionIdOf, sessionWorkspace } from '@dsh-workbench/shared/host-internal/unit';
import type { WorkspaceFolderPathsPayload } from '@dsh-workbench/shared/contract/protocol/workspace-folders';

export interface SessionWorkspace {
  readonly root: string;
  readonly title: string;
}

type RegisteredSessionId = Parameters<DshWorkspaceRegistry['resolveBySession']>[0];

interface EnvironmentFolders {
  readonly resources: readonly { readonly kind: string; readonly path: string }[];
}

function warnOf(ctx: DshHostContext, message: string, error: unknown): void {
  ctx.logger?.warn?.(`[dsh-workbench] ${message}：${messageOf(error)}`);
}

function sessionIdParam(sessionId: string | null | undefined): RegisteredSessionId | undefined {
  const trimmed = typeof sessionId === 'string' ? sessionId.trim() : '';
  return trimmed === '' ? undefined : (trimmed as RegisteredSessionId);
}

async function resolveAt(registry: DshWorkspaceRegistry, dir: string): Promise<DshWorkspaceRecord | undefined> {
  try {
    return await registry.resolveByPath(dir);
  } catch {
    return undefined;
  }
}

function mainDirectoryOf(registry: DshWorkspaceRegistry, record: DshWorkspaceRecord): string | null {
  try {
    return registry.environments.mainDirectory(record.defaultEnvironmentId);
  } catch {
    return null;
  }
}

function environmentOf(ctx: DshHostContext, registry: DshWorkspaceRegistry, record: DshWorkspaceRecord): EnvironmentFolders | null {
  try {
    const got = registry.environments.get(record.defaultEnvironmentId);
    if (got !== undefined) return got;
  } catch (error) {
    warnOf(ctx, '读取工作区 environment 失败', error);
    return null;
  }
  try {
    return registry.environments.require(record.defaultEnvironmentId) ?? null;
  } catch (error) {
    warnOf(ctx, '工作区 environment 读不出来', error);
    return null;
  }
}

function foldersOfRecord(ctx: DshHostContext, registry: DshWorkspaceRegistry, record: DshWorkspaceRecord): readonly string[] {
  const environment = environmentOf(ctx, registry, record);
  if (environment !== null) {
    const environmentId = String(record.defaultEnvironmentId);
    const folders = workspaceFoldersOf(
      { defaultEnvironmentId: environmentId, path: '' },
      [{ environmentId, resources: environment.resources }],
    ).filter((path) => path.trim() !== '').map(canonicalOf);
    if (folders.length > 0) return folders;
  }
  const main = mainDirectoryOf(registry, record);
  return main === null || main.trim() === '' ? [] : [canonicalOf(main)];
}

function parentsOf(workspace: string | null | undefined): readonly string[] {
  const start = typeof workspace === 'string' ? workspace.trim() : '';
  if (start === '') return [];
  const dirs: string[] = [];
  let dir = start.replace(/[\\/]+$/u, '');
  if (dir === '') dir = start;
  for (;;) {
    dirs.push(dir);
    const parent = dirname(dir);
    if (parent === dir) return dirs;
    dir = parent;
  }
}

function canonicalOf(dir: string): string {
  try {
    return realpathSync(dir);
  } catch {
    return dir;
  }
}

function resolveSession(ctx: DshHostContext, registry: DshWorkspaceRegistry, sessionId: string | null | undefined): DshWorkspaceRecord | undefined {
  const param = sessionIdParam(sessionId);
  if (param === undefined) return undefined;
  try {
    return registry.resolveBySession(param);
  } catch (error) {
    warnOf(ctx, '按会话反查工作区失败', error);
    return undefined;
  }
}

function rootForCwd(folders: readonly string[], cwd: string): string {
  const trimmed = cwd.trim();
  if (trimmed === '') return folders[0] ?? '';
  const direct = workspaceDirectoryRootOf(folders, trimmed);
  if (direct !== trimmed) return direct;
  const canonical = canonicalOf(trimmed);
  if (canonical !== trimmed) {
    const byCanonical = workspaceDirectoryRootOf(folders, canonical);
    if (byCanonical !== canonical) return byCanonical;
  }
  return trimmed;
}

function sessionHitOf(
  ctx: DshHostContext,
  registry: DshWorkspaceRegistry,
  record: DshWorkspaceRecord,
  workspace: string | null | undefined,
): SessionWorkspace | null {
  const folders = foldersOfRecord(ctx, registry, record);
  const mainDirectory = mainDirectoryOf(registry, record);
  const main = folders[0] ?? (mainDirectory === null ? '' : canonicalOf(mainDirectory));
  const root = rootForCwd(folders, typeof workspace === 'string' ? workspace : '') || main;
  return root === '' ? null : { root, title: record.title };
}

function recordsOf(ctx: DshHostContext, registry: DshWorkspaceRegistry): readonly DshWorkspaceRecord[] | null {
  try {
    return registry.list();
  } catch (error) {
    warnOf(ctx, '读取工作区登记表失败', error);
    return null;
  }
}

function folderHitOf(
  ctx: DshHostContext,
  registry: DshWorkspaceRegistry,
  workspace: string | null | undefined,
): SessionWorkspace | null {
  const trimmed = typeof workspace === 'string' ? workspace.trim() : '';
  if (trimmed === '') return null;
  const records = recordsOf(ctx, registry);
  if (records === null) return null;
  const candidates = [trimmed];
  const canonical = canonicalOf(trimmed);
  if (canonical !== trimmed) candidates.push(canonical);
  for (const record of records) {
    const folders = foldersOfRecord(ctx, registry, record);
    for (const candidate of candidates) {
      const matched = folderContainingPath(folders, candidate);
      if (matched !== null) return { root: matched, title: record.title };
    }
  }
  return null;
}

export async function sessionWorkspaceOf(
  ctx: DshHostContext,
  workspace: string | null,
  sessionId?: string | null,
): Promise<SessionWorkspace | null> {
  const registry = ctx.get('workspaceRegistry');
  if (registry === undefined) return null;
  const bySession = resolveSession(ctx, registry, sessionId);
  if (bySession !== undefined) return sessionHitOf(ctx, registry, bySession, workspace);
  for (const dir of parentsOf(workspace)) {
    const hit = await resolveAt(registry, dir);
    if (hit === undefined) continue;
    const main = mainDirectoryOf(registry, hit);
    if (main !== null) return { root: canonicalOf(main), title: hit.title };
  }
  return folderHitOf(ctx, registry, workspace);
}

export async function effectiveWorkspaceOf(
  ctx: DshHostContext,
  exec: ToolRunContext | undefined,
): Promise<string | null> {
  const cwd = sessionWorkspace(exec);
  const sessionId = sessionIdOf(exec) ?? undefined;
  if (cwd !== null) return (await sessionWorkspaceOf(ctx, cwd, sessionId))?.root ?? cwd;
  if (sessionId === undefined) return null;
  return (await sessionWorkspaceOf(ctx, null, sessionId))?.root ?? null;
}

function knownPathsOf(ctx: DshHostContext, registry: DshWorkspaceRegistry): ReadonlySet<string> | null {
  let records: readonly DshWorkspaceRecord[];
  try {
    records = registry.list();
  } catch (error) {
    warnOf(ctx, '读取工作区主目录登记失败', error);
    return null;
  }
  const known = new Set<string>();
  for (const one of records) {
    try {
      known.add(canonicalOf(registry.environments.mainDirectory(one.defaultEnvironmentId)));
    } catch (error) {
      warnOf(ctx, `读取工作区 ${String(one.id)} 主目录失败`, error);
    }
  }
  return known;
}

export function workspaceFolderPathsOf(ctx: DshHostContext): WorkspaceFolderPathsPayload {
  const registry = ctx.get('workspaceRegistry');
  if (registry === undefined) return { ok: true, environments: [] };
  const records = recordsOf(ctx, registry);
  if (records === null) return { ok: true, environments: [] };
  const byEnvironment = new Map<string, readonly string[]>();
  for (const record of records) {
    const environmentId = String(record.defaultEnvironmentId);
    if (byEnvironment.has(environmentId)) continue;
    const folders = foldersOfRecord(ctx, registry, record);
    if (folders.length > 0) byEnvironment.set(environmentId, folders);
  }
  return {
    ok: true,
    environments: [...byEnvironment].map(([environmentId, folders]) => ({ environmentId, folders })),
  };
}

export function registeredWorkspacePathOf(
  ctx: DshHostContext,
  workspace: string | null | undefined,
  sessionId?: string | null,
): string | null {
  const registry = ctx.get('workspaceRegistry');
  if (registry === undefined) return null;
  const bySession = resolveSession(ctx, registry, sessionId);
  if (bySession !== undefined) {
    return sessionHitOf(ctx, registry, bySession, workspace)?.root ?? null;
  }
  const dirs = parentsOf(workspace);
  if (dirs.length === 0) return null;
  const known = knownPathsOf(ctx, registry);
  if (known === null) return null;
  for (const dir of dirs) {
    if (known.has(dir)) return dir;
    const canonical = canonicalOf(dir);
    if (known.has(canonical)) return canonical;
  }
  return folderHitOf(ctx, registry, workspace)?.root ?? null;
}
