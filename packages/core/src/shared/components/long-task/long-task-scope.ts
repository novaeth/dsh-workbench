import type { ShellLongTaskRow } from '@dsh-workbench/shared';
import { pathWithinFolder } from '@dsh-workbench/shared';

export function longTaskInWorkspace(row: ShellLongTaskRow, workspace: string | null): boolean {
  return workspace === null || row.workspace === workspace || pathWithinFolder(workspace, row.workspace);
}
