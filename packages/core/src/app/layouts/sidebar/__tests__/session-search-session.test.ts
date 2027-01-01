import { describe, expect, it } from 'vitest';
import type {
  SessionId,
  SessionSearchFrame,
  SessionSearchItem,
  SessionSummary,
  SessionsSnapshot,
  WorkspaceView,
} from '@dsh-workbench/shared';
import {
  createSessionSearchSession,
  type SessionSearchContext,
  type SessionSearchSnapshot,
  type SessionSearchTimers,
} from '../search/session-search-session';
import type { SessionSearch, SessionSearchRequest } from '@/modules/sessions';

function row(id: string, patch: Partial<SessionSummary> = {}): SessionSummary {
  return {
    id,
    displayTitle: id,
    blank: false,
    running: false,
    updatedAt: 1,
    retainedBy: {},
    ...patch,
  } as SessionSummary;
}

function snapshot(rows: readonly SessionSummary[]): SessionsSnapshot {
  const byId: Record<string, SessionSummary> = {};
  for (const item of rows) byId[item.id] = item;
  return { byId, projectionsBySession: {} } as unknown as SessionsSnapshot;
}

function workspace(id: string, sessionIds: string[]): WorkspaceView {
  return {
    workspaceId: id,
    path: `/work/${id}`,
    title: id,
    sessionIds,
    createdAt: '',
    updatedAt: '',
  } as unknown as WorkspaceView;
}

function item(sessionId: string, snippet = `snippet ${sessionId}`): SessionSearchItem {
  return {
    sessionId: sessionId as SessionId,
    field: 'prompt',
    snippet,
    highlights: [{ start: 0, end: 7 }],
  } as SessionSearchItem;
}

function matches(...items: SessionSearchItem[]): SessionSearchFrame {
  return { type: 'matches', items };
}

function done(patch: Partial<Extract<SessionSearchFrame, { type: 'done' }>> = {}): SessionSearchFrame {
  return { type: 'done', available: true, hasMore: false, complete: true, ...patch };
}

interface Call {
  readonly request: SessionSearchRequest;
  readonly signal: AbortSignal;
}

function scriptsOf(...batch: readonly (readonly SessionSearchFrame[])[]): {
  calls: Call[];
  search: SessionSearch;
} {
  const calls: Call[] = [];
  const queue = [...batch];
  const search: SessionSearch = (request, signal) => {
    calls.push({ request, signal });
    const frames = queue.shift() ?? [done()];
    return (async function* () {
      for (const frame of frames) {
        await Promise.resolve();
        yield frame;
      }
    })();
  };
  return { calls, search };
}

function clock(): {
  timers: SessionSearchTimers;
  delays: number[];
  advance(ms: number): Promise<void>;
} {
  let now = 0;
  let nextId = 1;
  const delays: number[] = [];
  const tasks = new Map<number, { at: number; run: () => void }>();
  const timers: SessionSearchTimers = {
    setTimeout(callback, delayMs) {
      const id = nextId;
      nextId += 1;
      delays.push(delayMs);
      tasks.set(id, { at: now + delayMs, run: callback });
      return id;
    },
    clearTimeout(handle) {
      tasks.delete(handle as number);
    },
  };
  const flush = async (): Promise<void> => {
    for (let index = 0; index < 20; index += 1) await Promise.resolve();
  };
  return {
    timers,
    delays,
    async advance(ms: number) {
      const target = now + ms;
      for (;;) {
        let nextEntry: [number, { at: number; run: () => void }] | undefined;
        for (const entry of tasks) {
          if (entry[1].at > target) continue;
          if (nextEntry === undefined || entry[1].at < nextEntry[1].at) nextEntry = entry;
        }
        if (nextEntry === undefined) break;
        tasks.delete(nextEntry[0]);
        now = nextEntry[1].at;
        nextEntry[1].run();
        await flush();
      }
      now = target;
      await flush();
    },
  };
}

const CONTEXT: SessionSearchContext = {
  workspaces: [workspace('w1', ['alpha', 'beta', 'gamma']), workspace('w2', ['delta'])],
  list: snapshot([
    row('alpha', { displayTitle: 'Alpha 方案', updatedAt: 3 }),
    row('beta', { displayTitle: 'Beta 复盘', updatedAt: 2 }),
    row('gamma', { displayTitle: 'Gamma', updatedAt: 1 }),
    row('delta', { displayTitle: 'Delta', updatedAt: 4 }),
  ]),
  archivedSet: new Set(),
  engaged: new Set(),
};

function viewOf(now: { snapshot(): SessionSearchSnapshot }): SessionSearchSnapshot {
  return now.snapshot();
}

describe('会话搜索 session：流式窗口 / 退避 / 翻页 / 取消', () => {
  it('★ 150ms 去抖后才发请求；archived exclude；流式帧合并后 done 给 ready', async () => {
    const { calls, search } = scriptsOf(
      [matches(item('beta')), done()],
    );
    const time = clock();
    const session = createSessionSearchSession({ searchSessions: search, timers: time.timers });
    session.setContext(CONTEXT);
    session.setScope({ workspaceId: 'w1', query: '  x  ' });
    const initial = viewOf(session);
    expect(initial).toMatchObject({ searching: true, query: 'x', status: 'loading', loading: true, pending: true });
    expect(time.delays).toEqual([150]);
    await time.advance(149);
    expect(calls).toHaveLength(0);
    await time.advance(1);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.request).toEqual({ query: 'x', archived: 'exclude' });
    expect(calls[0]?.signal.aborted).toBe(false);
    const settled = viewOf(session);
    expect(settled.status).toBe('ready');
    expect(settled.loading).toBe(false);
    expect(settled.hits.hits.map((hit) => hit.row.id)).toEqual(['beta']);
    expect(settled.hits.hasMore).toBe(false);
    session.dispose();
  });

  it('★ matches 帧先露出候选命中（骨架仍在），done 才结束加载', async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const search: SessionSearch = () => (async function* () {
      yield matches(item('beta'));
      await gate;
      yield done();
    })();
    const time = clock();
    const session = createSessionSearchSession({ searchSessions: search, timers: time.timers });
    session.setContext(CONTEXT);
    session.setScope({ workspaceId: 'w1', query: 'x' });
    await time.advance(150);
    const streaming = viewOf(session);
    expect(streaming.status).toBe('loading');
    expect(streaming.loading).toBe(true);
    expect(streaming.skeleton).toBe(true);
    expect(streaming.hits.hits.map((hit) => hit.row.id)).toEqual(['beta']);
    release?.();
    await time.advance(0);
    const ready = viewOf(session);
    expect(ready.loading).toBe(false);
    expect(ready.status).toBe('ready');
    expect(ready.skeleton).toBe(false);
    session.dispose();
  });

  it('★ 未完成且仍在 indexing：按 2s 起、每次翻倍（上限 30s）重试，continuation 重拉', async () => {
    const { calls, search } = scriptsOf(
      [done({ available: false, complete: false, progress: { state: 'indexing' } })],
      [done({ available: false, complete: false, progress: { state: 'indexing' } })],
      [done({ available: true, complete: true })],
    );
    const time = clock();
    const session = createSessionSearchSession({ searchSessions: search, timers: time.timers });
    session.setContext(CONTEXT);
    session.setScope({ workspaceId: 'w1', query: 'x' });
    await time.advance(150);
    expect(calls).toHaveLength(1);
    expect(viewOf(session).indexing).toBe(true);
    expect(viewOf(session).status).toBe('unavailable');
    await time.advance(1999);
    expect(calls).toHaveLength(1);
    await time.advance(1);
    expect(calls).toHaveLength(2);
    expect(calls[1]?.request).toEqual({ query: 'x', archived: 'exclude', continuation: true });
    await time.advance(3999);
    expect(calls).toHaveLength(2);
    await time.advance(1);
    expect(calls).toHaveLength(3);
    expect(viewOf(session).indexing).toBe(false);
    expect(viewOf(session).status).toBe('ready');
    expect(viewOf(session).skeleton).toBe(false);
    session.dispose();
  });

  it('★ 流抛错：status=error、complete、不再重试', async () => {
    let succeeded = 0;
    const search: SessionSearch = () => {
      succeeded += 1;
      return {
        [Symbol.asyncIterator]() {
          return {
            async next(): Promise<IteratorResult<SessionSearchFrame>> {
              await Promise.resolve();
              throw new Error('boom');
            },
          };
        },
      };
    };
    const time = clock();
    const session = createSessionSearchSession({ searchSessions: search, timers: time.timers });
    session.setContext(CONTEXT);
    session.setScope({ workspaceId: 'w1', query: 'x' });
    await time.advance(150);
    const failed = viewOf(session);
    expect(failed.status).toBe('error');
    expect(failed.loading).toBe(false);
    expect(failed.pending).toBe(false);
    expect(failed.skeleton).toBe(false);
    expect(succeeded).toBe(1);
    await time.advance(10000);
    expect(succeeded).toBe(1);
    session.dispose();
  });

  it('★ loadMore：带上 expanded + seen + continuation 立即续拉；到结果上限后按 limit 截断', async () => {
    const { calls, search } = scriptsOf(
      [matches(item('beta')), done({ hasMore: true })],
      [matches(item('gamma')), done({ hasMore: false })],
    );
    const time = clock();
    const session = createSessionSearchSession({
      searchSessions: search,
      timers: time.timers,
      limits: { pageSize: 1, autoPages: 0 },
    });
    session.setContext(CONTEXT);
    session.setScope({ workspaceId: 'w1', query: 'x' });
    await time.advance(150);
    expect(viewOf(session).hits.hasMore).toBe(true);
    expect(viewOf(session).more).toBe(true);
    session.loadMore();
    expect(time.delays.at(-1)).toBe(0);
    await time.advance(0);
    expect(calls).toHaveLength(2);
    expect(calls[1]?.request).toEqual({
      query: 'x',
      archived: 'exclude',
      expanded: true,
      seen: ['beta'],
      continuation: true,
    });
    const all = viewOf(session);
    expect(all.hits.hits.map((hit) => hit.row.id)).toEqual(['beta', 'gamma']);
    expect(all.hits.hasMore).toBe(false);
    expect(all.more).toBe(false);
    session.dispose();
  });

  it('★ loading 时 loadMore 无效；无 hasMore 时只放大 limit，不重发请求', async () => {
    const { calls, search } = scriptsOf([matches(item('beta')), done({ hasMore: false })]);
    const time = clock();
    const session = createSessionSearchSession({
      searchSessions: search,
      timers: time.timers,
      limits: { pageSize: 1 },
    });
    session.setContext(CONTEXT);
    session.setScope({ workspaceId: 'w1', query: 'x' });
    session.loadMore();
    expect(calls).toHaveLength(0);
    await time.advance(150);
    expect(calls).toHaveLength(1);
    expect(viewOf(session).hits.hits).toHaveLength(1);
    session.loadMore();
    expect(calls).toHaveLength(1);
    await time.advance(0);
    expect(viewOf(session).hits.hits.map((hit) => hit.row.id)).toEqual(['beta']);
    session.dispose();
  });

  it('★ 自动翻页最多 3 次，每次放大 limit 并带 before 续拉', async () => {
    const { calls, search } = scriptsOf(
      [matches(item('beta')), done({ hasMore: true })],
      [matches(item('beta')), done({ hasMore: true })],
      [matches(item('beta')), done({ hasMore: true })],
      [matches(item('beta')), done({ hasMore: true })],
    );
    const time = clock();
    const session = createSessionSearchSession({
      searchSessions: search,
      timers: time.timers,
      limits: { pageSize: 2 },
    });
    session.setContext(CONTEXT);
    session.setScope({ workspaceId: 'w1', query: 'x' });
    await time.advance(150);
    await time.advance(0);
    await time.advance(0);
    await time.advance(0);
    await time.advance(0);
    expect(calls).toHaveLength(4);
    expect(calls.slice(1).every((call) => call.request.expanded === true)).toBe(true);
    expect(viewOf(session).hits.hits).toHaveLength(1);
    session.dispose();
  });

  it('★ 切 scope 取消上一轮（signal abort）并退回防抖；空查询/无工作区不发请求', async () => {
    const { calls, search } = scriptsOf(
      [done({ complete: false, progress: { state: 'indexing' } })],
      [done()],
    );
    const time = clock();
    const session = createSessionSearchSession({ searchSessions: search, timers: time.timers });
    session.setContext(CONTEXT);
    session.setScope({ workspaceId: undefined, query: 'x' });
    await time.advance(500);
    expect(calls).toHaveLength(0);
    expect(viewOf(session).status).toBe('loading');
    session.setScope({ workspaceId: 'w1', query: 'x' });
    await time.advance(150);
    expect(calls).toHaveLength(1);
    session.setScope({ workspaceId: 'w2', query: 'x' });
    expect(calls[0]?.signal.aborted).toBe(true);
    expect(calls).toHaveLength(1);
    await time.advance(150);
    expect(calls).toHaveLength(2);
    expect(calls[1]?.request.query).toBe('x');
    session.setScope({ workspaceId: 'w2', query: '   ' });
    await time.advance(500);
    expect(calls).toHaveLength(2);
    expect(viewOf(session)).toMatchObject({ searching: false, status: 'idle', loading: false, pending: false });
    session.dispose();
  });

  it('★ 候选只取当前工作区；refresh 重算并通知订阅者', async () => {
    const { search } = scriptsOf([matches(item('beta'), item('delta')), done()]);
    const time = clock();
    let context: SessionSearchContext = CONTEXT;
    const session = createSessionSearchSession({ searchSessions: search, timers: time.timers });
    session.setContext(context);
    let notified = 0;
    const unsubscribe = session.subscribe(() => {
      notified += 1;
    });
    session.setScope({ workspaceId: 'w1', query: 'x' });
    await time.advance(150);
    expect(viewOf(session).hits.hits.map((hit) => hit.row.id)).toEqual(['beta']);
    const before = notified;
    context = { ...CONTEXT, archivedSet: new Set(['beta']) };
    session.setContext(context);
    expect(notified).toBeGreaterThan(before);
    expect(viewOf(session).hits.hits.map((hit) => hit.row.id)).toEqual([]);
    unsubscribe();
    session.dispose();
  });

  it('★ dispose：清掉定时器并中止在飞请求，之后不再通知', async () => {
    const { calls, search } = scriptsOf([done({ complete: false, progress: { state: 'indexing' } })]);
    const time = clock();
    const session = createSessionSearchSession({ searchSessions: search, timers: time.timers });
    session.setContext(CONTEXT);
    session.setScope({ workspaceId: 'w1', query: 'x' });
    let notified = 0;
    session.subscribe(() => {
      notified += 1;
    });
    await time.advance(150);
    const before = notified;
    session.dispose();
    expect(calls[0]?.signal.aborted).toBe(true);
    await time.advance(10000);
    expect(notified).toBe(before);
    expect(calls).toHaveLength(1);
  });
});
