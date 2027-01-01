import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import { realpathSync } from 'node:fs';
import { dirname } from 'node:path';
import type { DshHostContext, DshWorkspaceRecord, DshWorkspaceRegistry } from '@dsh-workbench/shared/host-internal/dsh';
import type { ToolRunContext } from '@dsh-workbench/shared/host-internal/unit';
import { folderContainingPath, workspaceDirectoryRootOf, workspaceFoldersOf } from '@dsh-workbench/shared/host-internal/workspace';
import { sessionIdOf, sessionWorkspace } from '@dsh-workbench/shared/host-internal/unit';
import type { WorkspaceFolderPathsPayload } from '@dsh-workbench/shared/contract/protocol/workspace-folders';
import { hostLogOf } from '@dsh-workbench/shared/host-internal/text';

export interface SessionWorkspace {
  readonly root: string;
  readonly title: string;
}

interface WorkspaceRootView {
  session(sessionId: string | null | undefined): DshWorkspaceRecord | undefined;
  at(dir: string): DshWorkspaceRecord | undefined;
  records(): readonly DshWorkspaceRecord[] | null;
  foldersOf(record: DshWorkspaceRecord): readonly string[];
  mainOf(record: DshWorkspaceRecord): string | null;
}

interface WorkspaceRootRequest {
  readonly workspace: string | null | undefined;
  readonly sessionId?: string | null | undefined;
}

type RegisteredSessionId = Parameters<DshWorkspaceRegistry['resolveBySession']>[0];

interface EnvironmentFolders {
  readonly resources: readonly { readonly kind: string; readonly path: string }[];
}

function warnOf(ctx: DshHostContext, message: string, error: unknown): void {
  hostLogOf(ctx).warn(`${message}：${messageOf(error)}`);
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
  view: WorkspaceRootView,
  record: DshWorkspaceRecord,
  workspace: string | null | undefined,
): SessionWorkspace | null {
  const folders = view.foldersOf(record);
  const mainDirectory = view.mainOf(record);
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

function folderHitOf(view: WorkspaceRootView, workspace: string | null | undefined): SessionWorkspace | null {
  const trimmed = typeof workspace === 'string' ? workspace.trim() : '';
  if (trimmed === '') return null;
  const records = view.records();
  if (records === null) return null;
  const candidates = [trimmed];
  const canonical = canonicalOf(trimmed);
  if (canonical !== trimmed) candidates.push(canonical);
  for (const record of records) {
    const folders = view.foldersOf(record);
    for (const candidate of candidates) {
      const matched = folderContainingPath(folders, candidate);
      if (matched !== null) return { root: matched, title: record.title };
    }
  }
  return null;
}

function workspaceRootOf(view: WorkspaceRootView, request: WorkspaceRootRequest): SessionWorkspace | null {
  const bySession = view.session(request.sessionId);
  if (bySession !== undefined) return sessionHitOf(view, bySession, request.workspace);
  for (const dir of parentsOf(request.workspace)) {
    const hit = view.at(dir);
    if (hit === undefined) continue;
    const main = view.mainOf(hit);
    if (main !== null) return { root: canonicalOf(main), title: hit.title };
  }
  return folderHitOf(view, request.workspace);
}

function rootViewOf(
  ctx: DshHostContext,
  registry: DshWorkspaceRegistry,
  session: WorkspaceRootView['session'],
  at: WorkspaceRootView['at'],
  records: WorkspaceRootView['records'],
): WorkspaceRootView {
  return {
    session,
    at,
    records,
    foldersOf: (record) => foldersOfRecord(ctx, registry, record),
    mainOf: (record) => mainDirectoryOf(registry, record),
  };
}

export async function sessionWorkspaceOf(
  ctx: DshHostContext,
  workspace: string | null,
  sessionId?: string | null,
): Promise<SessionWorkspace | null> {
  const registry = ctx.get('workspaceRegistry');
  if (registry === undefined) return null;
  const sessionRecord = resolveSession(ctx, registry, sessionId);
  const hits = new Map<string, DshWorkspaceRecord>();
  if (sessionRecord === undefined) {
    for (const dir of parentsOf(workspace)) {
      const hit = await resolveAt(registry, dir);
      if (hit === undefined) continue;
      hits.set(dir, hit);
      if (mainDirectoryOf(registry, hit) !== null) break;
    }
  }
  const view = rootViewOf(
    ctx,
    registry,
    () => sessionRecord,
    (dir) => hits.get(dir),
    () => recordsOf(ctx, registry),
  );
  return workspaceRootOf(view, { workspace, sessionId });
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
  let loadedRecords: readonly DshWorkspaceRecord[] | null | undefined;
  const records = (): readonly DshWorkspaceRecord[] | null => {
    if (loadedRecords === undefined) loadedRecords = recordsOf(ctx, registry);
    return loadedRecords;
  };
  let byMain: Map<string, DshWorkspaceRecord> | null = null;
  const at = (dir: string): DshWorkspaceRecord | undefined => {
    if (byMain === null) {
      byMain = new Map();
      const list = records();
      if (list !== null) {
        for (const record of list) {
          const main = mainDirectoryOf(registry, record);
          if (main !== null) byMain.set(canonicalOf(main), record);
        }
      }
    }
    const direct = byMain.get(dir);
    if (direct !== undefined) return direct;
    const canonical = canonicalOf(dir);
    return canonical === dir ? undefined : byMain.get(canonical);
  };
  const view = rootViewOf(
    ctx,
    registry,
    () => resolveSession(ctx, registry, sessionId),
    at,
    records,
  );
  return workspaceRootOf(view, { workspace, sessionId })?.root ?? null;
}
