export const WORKSPACE_FOLDERS_ROUTE = 'workspace-folders';

export interface WorkspaceFolderPathsEntry {
  readonly environmentId: string;
  readonly folders: readonly string[];
}

export interface WorkspaceFolderPathsPayload {
  readonly ok?: true;
  readonly environments: readonly WorkspaceFolderPathsEntry[];
}
