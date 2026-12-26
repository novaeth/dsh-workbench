import { describe, expect, it } from 'vitest';
import type { SessionSummary, SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import { UNGROUPED_GROUP_ID, unassignedSessionIds } from '../session-groups';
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

  it('★ 默认只取工作区成员；includeUngrouped 把未挂工作区的会话补成未分组成员', () => {
    const list = snapshot([row('accounted'), row('orphan'), row('archived-orphan')]);
    const workspaces = [workspace('w1', '甲', ['accounted'])];
    const archivedIds = new Set(['archived-orphan']);

    const scoped = workspaceSessionCandidates({ workspaces, list, archivedIds });
    expect(scoped.map((entry) => entry.row.id)).toEqual(['accounted']);

    const withUngrouped = workspaceSessionCandidates({ workspaces, list, archivedIds, includeUngrouped: true });
    expect(withUngrouped.map((entry) => entry.row.id)).toEqual(['accounted', 'orphan']);
    expect(withUngrouped[0]?.ungrouped).toBeUndefined();
    expect(withUngrouped[1]).toMatchObject({
      ungrouped: true,
      workspace: '',
      workspaceId: UNGROUPED_GROUP_ID,
    });
  });

  it('★ unassignedSessionIds 只留下没被任何工作区记下的 id', () => {
    const workspaces = [workspace('w1', '甲', ['a']), workspace('w2', '乙', ['b'])];
    expect(unassignedSessionIds(workspaces, ['a', 'orphan', 'b', 'another'])).toEqual(['orphan', 'another']);
  });
});
