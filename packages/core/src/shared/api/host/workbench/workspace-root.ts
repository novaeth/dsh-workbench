import { realpathSync } from 'node:fs';
import { dirname } from 'node:path';
import type { DshHostContext, DshWorkspaceRecord, DshWorkspaceRegistry } from '@dsh-workbench/shared/host';
import { folderContainingPath, workspaceFoldersOf } from '@dsh-workbench/shared/host';

export interface SessionWorkspace {
  readonly root: string;
  readonly title: string;
}

type RegisteredSessionId = Parameters<DshWorkspaceRegistry['resolveBySession']>[0];

interface EnvironmentFolders {
  readonly resources: readonly { readonly kind: string; readonly path: string }[];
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

function environmentOf(registry: DshWorkspaceRegistry, record: DshWorkspaceRecord): EnvironmentFolders | null {
  try {
    const got = registry.environments.get(record.defaultEnvironmentId);
    if (got !== undefined) return got;
  } catch {
    return null;
  }
  try {
    return registry.environments.require(record.defaultEnvironmentId) ?? null;
  } catch {
    return null;
  }
}

function foldersOfRecord(registry: DshWorkspaceRegistry, record: DshWorkspaceRecord): readonly string[] {
  const environment = environmentOf(registry, record);
  if (environment !== null) {
    const environmentId = String(record.defaultEnvironmentId);
    const folders = workspaceFoldersOf(
      { defaultEnvironmentId: environmentId, path: '' },
      [{ environmentId, resources: environment.resources }],
    ).filter((path) => path.trim() !== '');
    if (folders.length > 0) return folders;
  }
  const main = mainDirectoryOf(registry, record);
  return main === null || main.trim() === '' ? [] : [main];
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

function resolveSession(registry: DshWorkspaceRegistry, sessionId: string | null | undefined): DshWorkspaceRecord | undefined {
  const param = sessionIdParam(sessionId);
  if (param === undefined) return undefined;
  try {
    return registry.resolveBySession(param);
  } catch {
    return undefined;
  }
}

function rootForCwd(folders: readonly string[], cwd: string): string {
  const trimmed = cwd.trim();
  if (trimmed === '') return folders[0] ?? '';
  const direct = folderContainingPath(folders, trimmed);
  if (direct !== null) return direct;
  const canonical = canonicalOf(trimmed);
  if (canonical !== trimmed) {
    const byCanonical = folderContainingPath(folders, canonical);
    if (byCanonical !== null) return byCanonical;
  }
  return trimmed;
}

function sessionHitOf(
  registry: DshWorkspaceRegistry,
  record: DshWorkspaceRecord,
  workspace: string | null | undefined,
): SessionWorkspace | null {
  const folders = foldersOfRecord(registry, record);
  const main = folders[0] ?? mainDirectoryOf(registry, record) ?? '';
  const root = rootForCwd(folders, typeof workspace === 'string' ? workspace : '') || main;
  return root === '' ? null : { root, title: record.title };
}

function recordsOf(registry: DshWorkspaceRegistry): readonly DshWorkspaceRecord[] | null {
  try {
    return registry.list();
  } catch {
    return null;
  }
}

function folderHitOf(
  registry: DshWorkspaceRegistry,
  workspace: string | null | undefined,
): SessionWorkspace | null {
  const trimmed = typeof workspace === 'string' ? workspace.trim() : '';
  if (trimmed === '') return null;
  const records = recordsOf(registry);
  if (records === null) return null;
  const candidates = [trimmed];
  const canonical = canonicalOf(trimmed);
  if (canonical !== trimmed) candidates.push(canonical);
  for (const record of records) {
    const folders = foldersOfRecord(registry, record);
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
  const bySession = resolveSession(registry, sessionId);
  if (bySession !== undefined) return sessionHitOf(registry, bySession, workspace);
  for (const dir of parentsOf(workspace)) {
    const hit = await resolveAt(registry, dir);
    if (hit === undefined) continue;
    const main = mainDirectoryOf(registry, hit);
    if (main !== null) return { root: main, title: hit.title };
  }
  return folderHitOf(registry, workspace);
}

function knownPathsOf(registry: DshWorkspaceRegistry): ReadonlySet<string> | null {
  try {
    return new Set(registry.list().map((one) => registry.environments.mainDirectory(one.defaultEnvironmentId)));
  } catch {
    return null;
  }
}

export function registeredWorkspacePathOf(
  ctx: DshHostContext,
  workspace: string | null | undefined,
  sessionId?: string | null,
): string | null {
  const registry = ctx.get('workspaceRegistry');
  if (registry === undefined) return null;
  const bySession = resolveSession(registry, sessionId);
  if (bySession !== undefined) {
    return sessionHitOf(registry, bySession, workspace)?.root ?? null;
  }
  const dirs = parentsOf(workspace);
  if (dirs.length === 0) return null;
  const known = knownPathsOf(registry);
  if (known === null) return null;
  for (const dir of dirs) {
    if (known.has(dir)) return dir;
    const canonical = canonicalOf(dir);
    if (known.has(canonical)) return canonical;
  }
  return folderHitOf(registry, workspace)?.root ?? null;
}
