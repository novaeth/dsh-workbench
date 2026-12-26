import { describe, expect, it } from 'vitest';
import {
  recentSeatInput,
  unreadSessions,
  type RecentSeatObservation,
  type RecentSeatReading,
  type RecentSeatSummary,
} from '../recent-seat-observation';

function summary(id: string, patch: Partial<RecentSeatSummary> = {}): RecentSeatSummary {
  return { id, updatedAt: 1, blank: false, running: false, ...patch };
}

function observation(patch: Partial<RecentSeatObservation> = {}): RecentSeatObservation {
  return {
    workspaces: [],
    archivedIds: new Set(),
    summaries: new Map(),
    running: new Map(),
    activity: new Map(),
    engaged: new Set(),
    unread: new Set(),
    pending: new Set(),
    ...patch,
  };
}

describe('宿主观察 → 抢位输入', () => {
  it('★ 候选跨工作区去重，跳过归档、子代理、空白；engaged 的空白会话算候选', () => {
    const summaries = new Map<string, RecentSeatSummary>([
      ['a', summary('a', { updatedAt: 10 })],
      ['b', summary('b', { blank: true })],
      ['child', summary('child', { origin: 'subagent' })],
      ['missing-in-list', summary('missing-in-list')],
    ]);
    const result = recentSeatInput(observation({
      workspaces: [
        { workspaceId: 'w1', label: '甲', sessionIds: ['archived', 'child', 'b', 'a', 'ghost'] },
        { workspaceId: 'w2', label: '乙', sessionIds: ['a'] },
      ],
      archivedIds: new Set(['archived']),
      summaries,
      engaged: new Set(['b']),
    }));
    expect(result.candidates).toEqual([
      { id: 'b', updatedAt: 1 },
      { id: 'a', updatedAt: 10 },
      { id: 'missing-in-list', updatedAt: 1 },
    ]);
    expect(result.active).toEqual({});
  });

  it('★ 未挂工作区的摘要也算候选：未 engaged 空白、归档、子代理不算，engaged 空白算', () => {
    const summaries = new Map<string, RecentSeatSummary>([
      ['u', summary('u', { updatedAt: 4 })],
      ['blank', summary('blank', { blank: true })],
      ['engaged-blank', summary('engaged-blank', { blank: true })],
      ['archived', summary('archived')],
      ['child', summary('child', { origin: 'subagent' })],
    ]);
    const result = recentSeatInput(observation({
      summaries,
      archivedIds: new Set(['archived']),
      engaged: new Set(['engaged-blank']),
    }));
    expect(result.candidates.map((candidate) => candidate.id)).toEqual(['u', 'engaged-blank']);
  });

  it('★ 活动位：待处理、未读、运行中（含运行中子代理挂到父会话）', () => {
    const summaries = new Map<string, RecentSeatSummary>([
      ['pending', summary('pending')],
      ['unread', summary('unread')],
      ['parent', summary('parent')],
      ['child', summary('child', { origin: 'subagent', parentSessionId: 'parent' })],
      ['idle', summary('idle')],
    ]);
    const result = recentSeatInput(observation({
      workspaces: [{ workspaceId: 'w1', label: '甲', sessionIds: ['pending', 'unread', 'parent', 'idle'] }],
      summaries,
      running: new Map([['child', true]]),
      pending: new Set(['pending']),
      unread: new Set(['unread']),
    }));
    expect(result.candidates.map((candidate) => candidate.id)).toEqual(['pending', 'unread', 'parent', 'idle']);
    expect(result.active).toEqual({
      pending: { pending: true, unread: false, running: false },
      unread: { pending: false, unread: true, running: false },
      parent: { pending: false, unread: false, running: true },
    });
  });

  it('★ 运行中取事件覆盖值；没有覆盖时用会话基线；子代理自己不算候选', () => {
    const summaries = new Map<string, RecentSeatSummary>([
      ['a', summary('a', { running: true })],
      ['b', summary('b', { running: true })],
      ['child', summary('child', { origin: 'subagent', parentSessionId: 'b', running: true })],
    ]);
    const result = recentSeatInput(observation({
      workspaces: [{ workspaceId: 'w1', label: '甲', sessionIds: ['a', 'b', 'child'] }],
      summaries,
      running: new Map([['a', false], ['b', false]]),
    }));
    expect(result.candidates.map((candidate) => candidate.id)).toEqual(['a', 'b']);
    expect(result.active).toEqual({ b: { pending: false, unread: false, running: true } });
  });

  it('★ updatedAt 取消息活动时间的较大值；不在候选里的活动位不输出', () => {
    const result = recentSeatInput(observation({
      workspaces: [{ workspaceId: 'w1', label: '甲', sessionIds: ['a', 'b'] }],
      summaries: new Map([['a', summary('a', { updatedAt: 5 })], ['b', summary('b', { updatedAt: 9 })]]),
      activity: new Map([['a', 9], ['b', 2]]),
      pending: new Set(['ghost']),
      unread: new Set(['ghost']),
      running: new Map([['ghost', true]]),
    }));
    expect(result.candidates).toEqual([
      { id: 'a', updatedAt: 9 },
      { id: 'b', updatedAt: 9 },
    ]);
    expect(result.active).toEqual({});
  });

  it('★ 未读口径：手工未读或完成轮次超过已读轮次', () => {
    const readings = new Map<string, RecentSeatReading>([
      ['a', { completedTurn: 2, readTurn: 1, manualUnread: false }],
      ['b', { completedTurn: 2, readTurn: 2, manualUnread: false }],
      ['c', { completedTurn: 0, readTurn: 0, manualUnread: true }],
    ]);
    expect([...unreadSessions(readings)]).toEqual(['a', 'c']);
  });
});
