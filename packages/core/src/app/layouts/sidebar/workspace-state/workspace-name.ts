import type { Translate, WorkspaceEnvironmentFolders, WorkspaceNamed } from '@dsh-workbench/shared';
import { displayNameOf, pathBase, workspaceFoldersOf } from '@dsh-workbench/shared';
import { workshopStateOf } from '@/shared/api/workshop-state';

export interface WorkspaceLabelItem extends WorkspaceNamed {
  readonly workspaceId: string;
  readonly defaultEnvironmentId?: string | undefined;
}

export function matchWorkspaces<
  T extends {
    readonly path: string;
    readonly title: string;
    readonly defaultEnvironmentId?: string | undefined;
  },
>(
  items: readonly T[],
  query: string,
  environments?: readonly WorkspaceEnvironmentFolders[] | null,
  defaultName?: string,
): T[] {
  const needle = query.trim().toLowerCase();
  if (needle === '') return [...items];
  return items.filter((workspace) => {
    const { dir, name } = displayNameOf(workspace, defaultName);
    const folders = workspaceFoldersOf(
      { defaultEnvironmentId: workspace.defaultEnvironmentId ?? '', path: workspace.path },
      environments,
    );
    const fields = [
      dir,
      name,
      workspace.path,
      ...folders.flatMap((folder) => [folder, pathBase(folder)]),
    ];
    return fields.some((field) => field.toLowerCase().includes(needle));
  });
}

export function workspaceTooltipOf(
  workspace: WorkspaceLabelItem,
  environments: readonly WorkspaceEnvironmentFolders[] | null | undefined,
  t: Translate,
): string {
  const folders = workspaceFoldersOf(
    { defaultEnvironmentId: workspace.defaultEnvironmentId ?? '', path: workspace.path },
    environments,
  );
  const lines = [
    t('project.folders.main', { path: folders[0] ?? workspace.path }),
    ...folders.slice(1).map((folder) => t('project.folders.other', { path: folder })),
  ];
  if (workshopStateOf(workspace, environments) === 'misconfigured') {
    lines.push(t('project.workshop.notMain'));
  }
  return lines.join('\n');
}
