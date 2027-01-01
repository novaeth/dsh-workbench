import { describe, expect, it, vi } from 'vitest';
import type {
  DshHostContext,
  DshSessionController,
  DshSessionId,
  DshWorkspaceRecord,
} from '@dsh-workbench/shared/host-internal/base';
import { createManualTimers } from '@dsh-workbench/shared/testing';
import { DIY_PRESET_ID } from '@/shared/api/diy';
import {
  createWorkshopSessionOwner,
  registerWorkshopSession,
  type WorkshopSessionProblem,
} from '../workbench/workshop-session';

const PATH = '/Users/you/.dsh/workbench/diy';

function workspaceOf(sessionIds: readonly string[]): DshWorkspaceRecord {
  return {
    id: 'w-diy',
    path: PATH,
    title: '工作台DIY',
    createdAt: '2026-11-27T00:00:00.000Z',
    updatedAt: '2026-11-27T00:00:00.000Z',
    sessionIds,
  } as unknown as DshWorkspaceRecord;
}

function presetNotReadyError(): Error & { code: string } {
  return Object.assign(new Error('preset not found'), { code: 'agent-preset/not-found' });
}

function flush(): Promise<void> {
  return Promise.resolve().then(() => Promise.resolve());
}

function harness(options: { readonly sessionIds?: readonly string[]; readonly createSessions?: () => Promise<unknown> } = {}) {
  const create = vi.fn(() => Promise.resolve(workspaceOf(options.sessionIds ?? [])));
  const sessions = vi.fn(options.createSessions ?? (() => Promise.resolve({ sessionId: 's-1' as DshSessionId })));
  const problems: WorkshopSessionProblem[] = [];
  const timers = createManualTimers(0);
  const owner = createWorkshopSessionOwner(PATH, (problem) => problems.push(problem), {
    timers,
    retryMs: 250,
    deadlineMs: 15_000,
  });
  return {
    owner,
    registry: { create },
    sessions: { create: sessions } as unknown as Pick<DshSessionController, 'create'>,
    create,
    sessionsCreate: sessions,
    problems,
    timers,
  };
}

describe('工坊首会话：一个 owner 建一次', () => {
  it('★ registry 先到：只登记工作区一次；会话控制器到位后建首会话一次', async () => {
    const box = harness();

    box.owner.attachRegistry(box.registry);
    box.owner.attachRegistry(box.registry);
    await flush();
    expect(box.create).toHaveBeenCalledTimes(1);
    expect(box.sessionsCreate).not.toHaveBeenCalled();

    box.owner.attachSessions(box.sessions);
    box.owner.attachSessions(box.sessions);
    await flush();
    expect(box.create).toHaveBeenCalledTimes(1);
    expect(box.sessionsCreate).toHaveBeenCalledTimes(1);
    expect(box.create).toHaveBeenCalledWith(PATH, '工作台DIY');
    expect(box.sessionsCreate).toHaveBeenCalledWith({ workspaceId: 'w-diy', agentPreset: DIY_PRESET_ID });
    expect(box.problems).toEqual([]);
  });

  it('两个注入回调都触发时，同一个工作区仍只 create 一次', async () => {
    const box = harness();

    box.owner.attachRegistry(box.registry);
    box.owner.attachSessions(box.sessions);
    box.owner.attachRegistry(box.registry);
    box.owner.attachSessions(box.sessions);
    await flush();

    expect(box.create).toHaveBeenCalledTimes(1);
    expect(box.sessionsCreate).toHaveBeenCalledTimes(1);
  });

  it('已经有会话：不再建第二条', async () => {
    const box = harness({ sessionIds: ['s-0'] });

    box.owner.attachRegistry(box.registry);
    box.owner.attachSessions(box.sessions);
    await flush();

    expect(box.sessionsCreate).not.toHaveBeenCalled();
    expect(box.problems).toEqual([]);
  });

  it('这个 dsh 没有会话控制器：只登记工作区，不建会话也不抛', async () => {
    const box = harness();

    box.owner.attachRegistry(box.registry);
    await flush();

    expect(box.create).toHaveBeenCalledTimes(1);
    expect(box.sessionsCreate).not.toHaveBeenCalled();
    expect(box.problems).toEqual([]);
  });

  it('登记工作区失败：报 failed 一次，不抛', async () => {
    const box = harness();
    box.registry.create.mockRejectedValueOnce(new Error('目录不在'));

    box.owner.attachRegistry(box.registry);
    box.owner.attachSessions(box.sessions);
    await flush();

    expect(box.problems).toHaveLength(1);
    expect(box.problems[0]?.outcome).toBe('failed');
    expect(String(box.problems[0]?.error)).toContain('目录不在');
    expect(box.sessionsCreate).not.toHaveBeenCalled();
  });

  it('preset 暂未就绪：按注入时钟重试，就绪后建一次', async () => {
    let attempts = 0;
    const box = harness({
      createSessions: () => {
        attempts += 1;
        if (attempts < 3) return Promise.reject(presetNotReadyError());
        return Promise.resolve({ sessionId: 's-1' as DshSessionId });
      },
    });

    box.owner.attachRegistry(box.registry);
    box.owner.attachSessions(box.sessions);
    await flush();
    expect(box.sessionsCreate).toHaveBeenCalledTimes(1);

    box.timers.advance(250);
    await flush();
    expect(box.sessionsCreate).toHaveBeenCalledTimes(2);

    box.timers.advance(250);
    await flush();
    expect(box.sessionsCreate).toHaveBeenCalledTimes(3);
    expect(box.problems).toEqual([]);
  });

  it('超时放弃：报 timeout 一次，不再排新的重试', async () => {
    const box = harness({ createSessions: () => Promise.reject(presetNotReadyError()) });

    box.owner.attachRegistry(box.registry);
    box.owner.attachSessions(box.sessions);
    await flush();
    box.timers.advance(15_000);
    await flush();

    expect(box.problems).toHaveLength(1);
    expect(box.problems[0]?.outcome).toBe('timeout');
    expect(box.timers.pending()).toBe(0);
  });

  it('非 preset 错误直接报 failed，不重试', async () => {
    const box = harness({ createSessions: () => Promise.reject(new Error('磁盘满')) });

    box.owner.attachRegistry(box.registry);
    box.owner.attachSessions(box.sessions);
    await flush();
    box.timers.advance(1_000);
    await flush();

    expect(box.sessionsCreate).toHaveBeenCalledTimes(1);
    expect(box.problems).toHaveLength(1);
    expect(box.problems[0]?.outcome).toBe('failed');
  });
});

describe('registerWorkshopSession：两个注入回调共用一个 owner', () => {
  it('两个回调各触发一次，也只建一个工作区与一条首会话', async () => {
    const logs: string[] = [];
    const injected: { keys: readonly string[]; callback: (scoped: DshHostContext) => void }[] = [];
    const registry = { create: vi.fn(() => Promise.resolve(workspaceOf([]))) };
    const sessions = { create: vi.fn(() => Promise.resolve({ sessionId: 's-1' as DshSessionId })) };
    const scoped = {
      get: (key: string) => (key === 'workspaceRegistry' ? registry : key === 'sessionController' ? sessions : undefined),
    } as unknown as DshHostContext;
    const ctx = {
      logger: { warn: (message: string) => logs.push(message) },
      inject: (keys: readonly string[], callback: (scoped: DshHostContext) => void) => {
        injected.push({ keys, callback });
      },
    } as unknown as DshHostContext;
    const previous = process.env.DSH_WORKBENCH_HOME;
    process.env.DSH_WORKBENCH_HOME = '/tmp/wb-workshop-session-test';
    try {
      registerWorkshopSession(ctx);
      for (const entry of injected) entry.callback(scoped);
      await flush();
    } finally {
      if (previous === undefined) delete process.env.DSH_WORKBENCH_HOME;
      else process.env.DSH_WORKBENCH_HOME = previous;
    }

    expect(injected.map((entry) => entry.keys.join(','))).toEqual(['workspaceRegistry', 'workspaceRegistry,sessionController']);
    expect(registry.create).toHaveBeenCalledTimes(1);
    expect(sessions.create).toHaveBeenCalledTimes(1);
    expect(logs).toEqual([]);
  });
});
