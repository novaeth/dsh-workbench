import { DEFAULT_WORKSPACE_TITLE } from '../../config/constants.js';
import { pathBase } from '../ui.js';

export interface WorkspaceNamed {
  readonly path: string;
  readonly title: string;
}

export interface WorkspaceDisplayName {
  readonly dir: string;
  readonly name: string;
}

export function workspaceDirOf(workspace: { readonly path: string }): string {
  return pathBase(workspace.path) || workspace.path;
}

export function isDefaultWorkspace(workspace: WorkspaceNamed): boolean {
  return workspace.title.trim() === DEFAULT_WORKSPACE_TITLE || workspaceDirOf(workspace) === DEFAULT_WORKSPACE_TITLE;
}

export function displayNameOf(workspace: WorkspaceNamed, defaultName?: string): WorkspaceDisplayName {
  const dir = workspaceDirOf(workspace);
  const title = workspace.title.trim();
  const isDefault = isDefaultWorkspace(workspace);
  const custom = title !== '' && title !== dir && title !== DEFAULT_WORKSPACE_TITLE;
  const defaultSubtitle = isDefault && defaultName !== undefined && defaultName !== dir ? defaultName : '';
  return { dir, name: custom ? title : defaultSubtitle };
}

export function workspaceLabelOf(workspace: WorkspaceNamed, defaultName?: string): string {
  const { dir, name } = displayNameOf(workspace, defaultName);
  return name !== '' ? name : dir || workspace.title.trim();
}

export function workspaceLabelTextOf(label: string, defaultName?: string): string {
  return label === DEFAULT_WORKSPACE_TITLE && defaultName !== undefined ? defaultName : label;
}
