import type { DshClientContext, WorkspaceId } from '@dsh-workbench/shared';
import { selectProject } from '@/app/layouts/project-selection';
import { openWorkspaceByPath } from '../session/session-pick';

type LongTaskWorkspaceOpener = (path: string) => void;

let opener: LongTaskWorkspaceOpener | null = null;

export function setLongTaskWorkspaceOpener(next: LongTaskWorkspaceOpener | null): void {
  opener = next;
}

export function openLongTaskWorkspace(path: string): void {
  opener?.(path);
}

export function connectLongTaskWorkspace(ctx: DshClientContext): void {
  setLongTaskWorkspaceOpener((path) => {
    openWorkspaceByPath(ctx.workspaces.list.getSnapshot().items, path, (workspaceId) => {
      selectProject(workspaceId);
      void ctx.uiWorkspace.openWorkspace(workspaceId as WorkspaceId);
    });
  });
}
