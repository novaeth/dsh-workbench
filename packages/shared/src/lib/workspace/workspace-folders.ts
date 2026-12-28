/** 算文件夹列表所需的最小工作区形状：默认 environment 与主文件夹路径。 */
export interface WorkspaceFoldersTarget {
  readonly defaultEnvironmentId: string;
  readonly path: string;
}

/** 一份 environment 的目录资源快照（有序文件夹列表）。 */
export interface WorkspaceEnvironmentFolders {
  readonly environmentId: string;
  readonly resources: readonly { readonly kind: string; readonly path: string }[];
}

/** 会话 id 与它当前的工作目录（目录根按会话的 cwd 归入文件夹或退回 cwd）。 */
export interface SessionDirectory {
  readonly id: string;
  readonly cwd?: string | undefined;
}

/** 算目录根所需的工作区信息：文件夹来源与成员会话。 */
export interface WorkspaceRootTarget extends WorkspaceFoldersTarget {
  readonly sessionIds: readonly string[];
}

/** `workspaceRootOf` 的入参：工作区、当前会话与 environment 快照。 */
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

/**
 * 判一个路径落不落在这个文件夹里（按路径前缀比，不是字符串包含）。
 * @param folder - 文件夹路径；末尾带不带分隔符都认。
 * @param path - 要判的路径。
 * @returns 同一路径或其子路径给 `true`；分隔符先归一（Windows 的 `\` 与 `/` 都认），盘符路径按大小写不敏感比。
 */
export function pathWithinFolder(folder: string, path: string): boolean {
  const base = comparablePath(folder);
  const target = comparablePath(path);
  if (base === '' || target === '') return false;
  if (target === base) return true;
  return target.startsWith(base.endsWith('/') ? base : `${base}/`);
}

/**
 * 取一个工作区的有序文件夹列表：优先用 environment 的目录资源，缺失或为空时回退主文件夹。
 * @param workspace - 工作区默认 environment 与主文件夹路径。
 * @param environments - environment 快照；不给或没匹配到就按主文件夹。
 * @returns 至少一项的文件夹路径列表（不回传空数组）。
 */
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

/**
 * 在若干文件夹里找包含目标路径的那一个，多个命中取最深（路径最长）的文件夹。
 * @param folders - 候选文件夹列表。
 * @param path - 要归属的路径。
 * @returns 命中的文件夹原路径；都不包含给 `null`。
 */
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

/**
 * 在若干文件夹里求一个目录的根：目录落在某个文件夹里取该文件夹，目录为空时取主文件夹（第一个文件夹），否则取 trim 后的原目录。
 * @param folders - 候选文件夹列表；第一项视为主文件夹。
 * @param directory - 要归属的目录。
 * @returns 目录根路径；文件夹列表为空且目录为空时为空串。
 */
export function workspaceDirectoryRootOf(folders: readonly string[], directory: string): string {
  const trimmed = directory.trim();
  if (trimmed === '') return folders[0] ?? '';
  return folderContainingPath(folders, trimmed) ?? trimmed;
}

/**
 * 当前会话的有效目录根：cwd 落在某个文件夹里取该文件夹，否则取 cwd；会话不属于该工作区或缺失时回退主文件夹。
 * @param input - 工作区、当前会话目录与 environment 快照。
 * @returns 目录根路径；工作区没有文件夹时为空串。
 */
export function workspaceRootOf(input: WorkspaceRootInput): string {
  const folders = workspaceFoldersOf(input.workspace, input.environments);
  const main = folders[0] ?? input.workspace.path;
  const session = input.session;
  if (session === null || session === undefined) return main;
  if (!input.workspace.sessionIds.includes(session.id)) return main;
  const cwd = typeof session.cwd === 'string' ? session.cwd : '';
  return workspaceDirectoryRootOf(folders, cwd);
}
