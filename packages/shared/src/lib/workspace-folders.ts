export interface WorkspaceFoldersTarget {
  readonly defaultEnvironmentId: string;
  readonly path: string;
}

export interface WorkspaceEnvironmentFolders {
  readonly environmentId: string;
  readonly resources: readonly { readonly kind: string; readonly path: string }[];
}

export interface SessionDirectory {
  readonly id: string;
  readonly cwd?: string | undefined;
}

export interface WorkspaceRootTarget extends WorkspaceFoldersTarget {
  readonly sessionIds: readonly string[];
}

export interface WorkspaceRootInput {
  readonly workspace: WorkspaceRootTarget;
  readonly session: SessionDirectory | null | undefined;
  readonly environments?: readonly WorkspaceEnvironmentFolders[] | null | undefined;
}

function comparablePath(value: string): string {
  const trimmed = value.trim();
  if (trimmed === '') return '';
  const stripped = trimmed.replace(/\\/g, '/').replace(/\/+$/u, '');
  if (stripped === '') return '/';
  return /^[A-Za-z]:/.test(stripped) || stripped.startsWith('//') ? stripped.toLowerCase() : stripped;
}

export function pathWithinFolder(folder: string, path: string): boolean {
  const base = comparablePath(folder);
  const target = comparablePath(path);
  if (base === '' || target === '') return false;
  if (target === base) return true;
  return target.startsWith(base.endsWith('/') ? base : `${base}/`);
}

export function workspaceFoldersOf(
  workspace: WorkspaceFoldersTarget,
  environments?: readonly WorkspaceEnvironmentFolders[] | null,
): readonly string[] {
  const environment = environments?.find((one) => one.environmentId === workspace.defaultEnvironmentId);
  const folders = environment?.resources
    .filter((resource) => resource.kind === 'dir' && resource.path.trim() !== '')
    .map((resource) => resource.path);
  return folders !== undefined && folders.length > 0 ? folders : [workspace.path];
}

export function folderContainingPath(folders: readonly string[], path: string): string | null {
  let best: string | null = null;
  let bestLength = -1;
  for (const folder of folders) {
    if (!pathWithinFolder(folder, path)) continue;
    const length = comparablePath(folder).length;
    if (length > bestLength) {
      best = folder;
      bestLength = length;
    }
  }
  return best;
}

export function workspaceRootOf(input: WorkspaceRootInput): string {
  const folders = workspaceFoldersOf(input.workspace, input.environments);
  const main = folders[0] ?? input.workspace.path;
  const session = input.session;
  if (session === null || session === undefined) return main;
  if (!input.workspace.sessionIds.includes(session.id)) return main;
  const cwd = typeof session.cwd === 'string' ? session.cwd.trim() : '';
  if (cwd === '') return main;
  return folderContainingPath(folders, cwd) ?? cwd;
}
