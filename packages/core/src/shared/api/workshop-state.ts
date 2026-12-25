import type { WorkspaceEnvironmentFolders } from '@dsh-workbench/shared';
import { workspaceFoldersOf } from '@dsh-workbench/shared';
import { isWorkshopPath } from './diy';

export type WorkshopState = 'none' | 'ready' | 'misconfigured';

export interface WorkshopWorkspaceTarget {
  readonly defaultEnvironmentId?: string | undefined;
  readonly path: string;
}

export function workshopStateOf(
  workspace: WorkshopWorkspaceTarget,
  environments?: readonly WorkspaceEnvironmentFolders[] | null,
): WorkshopState {
  const folders = workspaceFoldersOf(
    { defaultEnvironmentId: workspace.defaultEnvironmentId ?? '', path: workspace.path },
    environments,
  );
  if (!folders.some((folder) => isWorkshopPath(folder))) return 'none';
  return isWorkshopPath(folders[0] ?? '') ? 'ready' : 'misconfigured';
}

export function findWorkshop<T extends WorkshopWorkspaceTarget>(
  items: readonly T[],
  environments?: readonly WorkspaceEnvironmentFolders[] | null,
): { readonly workspace: T; readonly state: Exclude<WorkshopState, 'none'> } | null {
  let misconfigured: { readonly workspace: T; readonly state: 'misconfigured' } | null = null;
  for (const workspace of items) {
    const state = workshopStateOf(workspace, environments);
    if (state === 'ready') return { workspace, state };
    if (state === 'misconfigured' && misconfigured === null) misconfigured = { workspace, state };
  }
  return misconfigured;
}
