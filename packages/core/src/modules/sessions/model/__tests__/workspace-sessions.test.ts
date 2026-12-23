import { describe, expect, it } from 'vitest';
import type { SessionSummary, SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import { workspaceSessionCandidates } from '../workspace-sessions';

function row(id: string, patch: Partial<SessionSummary> = {}): SessionSummary {
  return {
    id,
    displayTitle: id,
    blank: false,
    running: false,
    updatedAt: 1,
    retainedBy: {},
    ...patch,
  };
}

function snapshot(rows: readonly SessionSummary[]): SessionsSnapshot {
  const byId: Record<string, SessionSummary> = {};
  for (const item of rows) byId[item.id] = item;
  return { byId, projectionsBySession: {} } as unknown as SessionsSnapshot;
}

function workspace(id: string, title: string, sessionIds: string[]): WorkspaceView {
  return {
    workspaceId: id,
    path: `/work/${id}`,
    title,
    sessionIds,
    createdAt: '',
    updatedAt: '',
  } as unknown as WorkspaceView;
}

describe('workspaceSessionCandidates', () => {
  it('★ 跨工作区去重并跳过归档、子代理、空白与快照缺失项', () => {
    const list = snapshot([
      row('archived'),
      row('child', { origin: 'subagent' }),
      row('blank', { blank: true }),
      row('dup'),
    ]);
    const result = workspaceSessionCandidates({
      workspaces: [
        workspace('w1', '甲', ['archived', 'child', 'blank', 'dup', 'missing']),
        workspace('w2', '乙', ['dup']),
      ],
      list,
      archivedIds: new Set(['archived']),
    });
    expect(result.map((entry) => entry.row.id)).toEqual(['dup']);
    expect(result[0]?.workspaceId).toBe('w1');
    expect(result[0]?.workspace).toBe('甲');
  });

  it('★ 工作区标题为空时带路径作为标识', () => {
    const list = snapshot([row('solo')]);
    const workspaces = [workspace('w1', '', ['solo'])];
    const result = workspaceSessionCandidates({ workspaces, list, archivedIds: new Set() });
    expect(result[0]?.workspace).toBe(workspaces[0]?.path);
  });
});
