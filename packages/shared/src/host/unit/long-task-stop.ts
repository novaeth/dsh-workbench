import type { LongTaskTreeStatus } from '../../contract/long-task/tree.js';
import { pathWithinFolder } from '../../lib/workspace/workspace-folders.js';
import type { LongTaskTreeRuns } from './long-task-host.js';

export type LongTaskStopOutcome =
  | { readonly kind: 'stopped'; readonly unit: string; readonly id: string; readonly target: string }
  | { readonly kind: 'missing-id' }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'no-workspace'; readonly workspace: string }
  | {
      readonly kind: 'already-stopping';
      readonly unit: string;
      readonly id: string;
      readonly target: string;
    }
  | { readonly kind: 'not-stoppable'; readonly unit: string; readonly id: string; readonly target: string }
  | { readonly kind: 'out-of-workspace'; readonly workspace: string }
  | { readonly kind: 'not-running'; readonly status: LongTaskTreeStatus };

function workspaceHas(root: string, workspace: string): boolean {
  return workspace === root || pathWithinFolder(root, workspace);
}

export function stopLongTaskOf(input: {
  readonly runs: LongTaskTreeRuns;
  readonly unit: string;
  readonly id: string;
  readonly workspace: string | null | undefined;
  readonly by?: string | undefined;
}): LongTaskStopOutcome {
  const { runs, unit, id, workspace, by } = input;
  if (id.trim() === '') return { kind: 'missing-id' };
  const snapshot = runs.snapshot(id);
  if (snapshot === null) return { kind: 'not-found' };
  if (workspace === null || workspace === undefined || workspace.trim() === '') {
    return { kind: 'no-workspace', workspace: snapshot.workspace };
  }
  if (!workspaceHas(workspace, snapshot.workspace)) {
    return { kind: 'out-of-workspace', workspace: snapshot.workspace };
  }
  if (snapshot.status === 'stopping') {
    return { kind: 'already-stopping', unit, id, target: snapshot.target };
  }
  if (!runs.stoppableOf(id)) {
    return { kind: 'not-stoppable', unit, id, target: snapshot.target };
  }
  if (!runs.stop(id, by)) return { kind: 'not-running', status: snapshot.status };
  return { kind: 'stopped', unit, id, target: snapshot.target };
}
