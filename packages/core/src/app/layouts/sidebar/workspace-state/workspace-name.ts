import type { Translate, WorkspaceEnvironmentFolders } from '@dsh-workbench/shared';
import { DEFAULT_WORKSPACE_TITLE, workspaceFoldersOf } from '@dsh-workbench/shared';
import { workshopStateOf } from '@/shared/api/workshop-state';

export interface Named {
  readonly path: string;
  readonly title: string;
}

export interface WorkspaceLabelItem extends Named {
  readonly workspaceId: string;
  readonly defaultEnvironmentId?: string | undefined;
}

export interface WorkspaceDisplayName {
  readonly dir: string;
  readonly name: string;
}

export function basenameOf(path: string): string {
  const trimmed = path.replace(/[\\/]+$/u, '');
  if (trimmed === '') return '';
  const parts = trimmed.split(/[\\/]/u);
  return parts[parts.length - 1] ?? '';
}

export function displayNameOf(workspace: Named): WorkspaceDisplayName {
  const dir = basenameOf(workspace.path) || workspace.path;
  const title = workspace.title.trim();
  const custom = title !== '' && title !== dir && title !== DEFAULT_WORKSPACE_TITLE;
  return { dir, name: custom ? title : '' };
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
): T[] {
  const needle = query.trim().toLowerCase();
  if (needle === '') return [...items];
  return items.filter((workspace) => {
    const { dir, name } = displayNameOf(workspace);
    const folders = workspaceFoldersOf(
      { defaultEnvironmentId: workspace.defaultEnvironmentId ?? '', path: workspace.path },
      environments,
    );
    const fields = [
      dir,
      name,
      workspace.path,
      ...folders.flatMap((folder) => [folder, basenameOf(folder)]),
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
  const lines =
    folders.length === 0
      ? [t('project.folders.main', { path: workspace.path })]
      : [
          t('project.folders.main', { path: folders[0] ?? workspace.path }),
          ...folders.slice(1).map((folder) => t('project.folders.other', { path: folder })),
        ];
  if (workshopStateOf(workspace, environments) === 'misconfigured') {
    lines.push(t('project.workshop.notMain'));
  }
  return lines.join('\n');
}
