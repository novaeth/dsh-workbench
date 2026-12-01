import { describe, expect, it } from 'vitest';
import { createLongTaskRegistry, type LongTaskBase, type LongTaskRegistry } from '@dsh-workbench/shared/host';
import { LONG_TASKS_ROUTE } from '@/kernel/contract/long-tasks';
import { shellLongTaskRows } from '../long-tasks';

const pending = (): Promise<never> => new Promise<never>(() => {});

function registry(seed: { readonly workspace: string; readonly target: string; readonly session?: string }): LongTaskRegistry<LongTaskBase> {
  const runs = createLongTaskRegistry<LongTaskBase>({
    run: pending,
    view: (snapshot) => ({ target: snapshot.target }),
  });
  runs.start(seed);
  return runs;
}

describe('shellLongTaskRows：左栏那颗 loading 点读的那份清单', () => {
  it('★★ 全进程挂着的那几把注册表一起收，每条带上是哪个单元起的', () => {
    const rows = shellLongTaskRows(
      new Map([
        ['inventory', registry({ workspace: '/w/a', target: 'env-prod', session: 's-1' })],
        ['board', registry({ workspace: '/w/b', target: 'board' })],
      ]),
    );

    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ unit: 'inventory', workspace: '/w/a', target: 'env-prod', session: 's-1', status: 'running' });
    expect(rows[1]).toMatchObject({ unit: 'board', workspace: '/w/b', target: 'board', status: 'running' });
    expect(rows[1]?.session).toBeUndefined();
  });

  it('★★ 模块声明了 stoppable 才在行上带这个键；没声明就不带（老注册表一样）', () => {
    const stoppable = createLongTaskRegistry<LongTaskBase>({
      stoppable: true,
      run: pending,
      view: (snapshot) => ({ target: snapshot.target }),
    });
    stoppable.start({ workspace: '/w/a', target: 'env-prod' });

    const plain = createLongTaskRegistry<LongTaskBase>({
      run: pending,
      view: (snapshot) => ({ target: snapshot.target }),
    });
    plain.start({ workspace: '/w/a', target: 'env-prod' });

    const rows = shellLongTaskRows(
      new Map<string, LongTaskRegistry<LongTaskBase>>([
        ['inventory', stoppable],
        ['board', plain],
      ]),
    );

    expect(rows[0]).toMatchObject({ unit: 'inventory', stoppable: true });
    expect(rows[1]).not.toHaveProperty('stoppable');
  });

  it('★★ 同一个任务跑过多趟只留一行：活的那趟优先，否则留最新的一趟', async () => {
    let clock = '2026-10-21T02:00:00.000Z';
    const runs = createLongTaskRegistry<LongTaskBase>({
      now: () => clock,
      recentMs: 600_000,
      run: async () => 'ok',
      view: (snapshot) => ({ target: snapshot.target }),
    });

    const first = runs.start({ workspace: '/w/a', target: 'env-prod' });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    clock = '2026-10-21T02:05:00.000Z';
    const second = runs.start({ workspace: '/w/a', target: 'env-prod' });

    const rows = shellLongTaskRows(new Map([['inventory', runs]]));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'running', id: second.id });
    expect(rows[0]?.id).not.toBe(first.id);
  });

  it('★ 登录那一步的 loginUrl / step / why 跟着行走，外壳才画得出「去登录」', async () => {
    const runs = createLongTaskRegistry<LongTaskBase>({
      run: async ({ onStep, signal }) => {
        onStep({ kind: 'start', text: '未登录', loginUrl: 'https://example.test/login' });
        await new Promise<void>((resolve) => {
          signal.addEventListener('abort', () => resolve(), { once: true });
        });
        return 'ok';
      },
      view: (snapshot) => ({ target: snapshot.target }),
    });
    runs.start({ workspace: '/w/a', target: 'env-prod' });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    const rows = shellLongTaskRows(new Map([['inventory', runs]]));

    expect(rows[0]).toMatchObject({
      status: 'needs-login',
      step: '未登录',
      steps: ['未登录'],
      history: [{ kind: 'start', text: '未登录' }],
      loginUrl: 'https://example.test/login',
    });
  });

  it('★★ 收尾行留 recentMs：seen 透传；窗口外掉；标过看过也还在（只是提示不亮）', async () => {
    let clock = '2026-10-21T02:00:00.000Z';
    const runs = createLongTaskRegistry<LongTaskBase>({
      now: () => clock,
      recentMs: 60_000,
      run: async () => 'ok',
      view: (snapshot) => ({ target: snapshot.target }),
    });
    const started = runs.start({ workspace: '/w/a', target: 'env-prod' });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    const [settled] = shellLongTaskRows(new Map([['inventory', runs]]));
    expect(settled).toMatchObject({ status: 'ok', seen: false });

    expect(runs.seen(started.id)).toBe(true);
    expect(shellLongTaskRows(new Map([['inventory', runs]]))[0]?.seen).toBe(true);

    clock = '2026-10-21T02:01:01.000Z';
    expect(shellLongTaskRows(new Map([['inventory', runs]]))).toEqual([]);
  });


  it('★★ 进度跟着行走：`progress` 原样进外壳行，没有就不落这个键', async () => {
    const runs = createLongTaskRegistry<LongTaskBase>({
      run: async ({ onProgress, signal }) => {
        onProgress({ done: 2, total: 5 });
        await new Promise<void>((resolve) => {
          signal.addEventListener('abort', () => resolve(), { once: true });
        });
        return 'ok';
      },
      view: (snapshot) => ({ target: snapshot.target }),
    });
    runs.start({ workspace: '/w/a', target: 'env-prod' });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    const [withProgress] = shellLongTaskRows(new Map([['inventory', runs]]));
    expect(withProgress).toMatchObject({ status: 'running', progress: { done: 2, total: 5 } });
    expect(withProgress).not.toHaveProperty('plan');

    const quiet = createLongTaskRegistry<LongTaskBase>({
      run: () => new Promise((resolve) => setTimeout(() => resolve('ok'), 50)),
      view: (snapshot) => ({ target: snapshot.target }),
    });
    quiet.start({ workspace: '/w/b', target: 'board' });
    const [noProgress] = shellLongTaskRows(new Map([['board', quiet]]));
    expect(noProgress).not.toHaveProperty('progress');
  });

  it('★★ 人工干预节点跟着行走：needs-human 的 intervention 原样透传，没这一步的行不带这个键', async () => {
    const runs = createLongTaskRegistry<LongTaskBase>({
      run: async ({ onStep, signal }) => {
        onStep({
          kind: 'info',
          text: '去控制台确认',
          intervention: {
            title: '去控制台点「确认发布」',
            hint: '凭证过期了',
            actions: [
              { kind: 'open-url', url: 'https://example.test/console', label: '打开控制台' },
              { kind: 'copy', text: 'abc-123' },
            ],
          },
        });
        await new Promise<void>((resolve) => {
          signal.addEventListener('abort', () => resolve(), { once: true });
        });
        return 'ok';
      },
      view: (snapshot) => ({ target: snapshot.target }),
    });
    runs.start({ workspace: '/w/a', target: 'env-prod' });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    const rows = shellLongTaskRows(
      new Map([
        ['board', runs],
        ['inventory', registry({ workspace: '/w/b', target: 'board' })],
      ]),
    );

    expect(rows[0]).toMatchObject({
      status: 'needs-human',
      intervention: {
        title: '去控制台点「确认发布」',
        hint: '凭证过期了',
        actions: [
          { kind: 'open-url', url: 'https://example.test/console', label: '打开控制台' },
          { kind: 'copy', text: 'abc-123' },
        ],
      },
    });
    expect(rows[1]?.intervention).toBeUndefined();
    expect(rows[1]).not.toHaveProperty('intervention');
  });

  it('★★ 模块给了 recheck → 每行带 `resumable: true`；没给的、上一版那份注册表都不带这个键', () => {
    const resumable = createLongTaskRegistry<LongTaskBase>({
      run: pending,
      recheck: () => undefined,
      view: (snapshot) => ({ target: snapshot.target }),
    });
    resumable.start({ workspace: '/w/a', target: 'env-prod' });

    const legacy = {
      live: () => [{ id: 'x', workspace: '/w/c', target: 't', status: 'running' }],
    } as unknown as LongTaskRegistry<LongTaskBase>;

    const rows = shellLongTaskRows(
      new Map<string, LongTaskRegistry<LongTaskBase>>([
        ['inventory', resumable],
        ['board', registry({ workspace: '/w/b', target: 'board' })],
        ['stale', legacy],
      ]),
    );

    expect(rows[0]?.resumable).toBe(true);
    expect(rows[1]?.resumable).toBeUndefined();
    expect(rows[1]).not.toHaveProperty('resumable');
    expect(rows[2]).not.toHaveProperty('resumable');
  });

  it('★★ 模块给了 answer → 每行带 `answerable: true`；没给的、上一版那份注册表都不带这个键', () => {
    const answerable = createLongTaskRegistry<LongTaskBase>({
      run: pending,
      answer: () => undefined,
      view: (snapshot) => ({ target: snapshot.target }),
    });
    answerable.start({ workspace: '/w/a', target: 'env-prod' });

    const legacy = {
      live: () => [{ id: 'x', workspace: '/w/c', target: 't', status: 'running' }],
    } as unknown as LongTaskRegistry<LongTaskBase>;

    const rows = shellLongTaskRows(
      new Map<string, LongTaskRegistry<LongTaskBase>>([
        ['inventory', answerable],
        ['board', registry({ workspace: '/w/b', target: 'board' })],
        ['stale', legacy],
      ]),
    );

    expect(rows[0]?.answerable).toBe(true);
    expect(rows[0]?.resumable).toBeUndefined();
    expect(rows[1]?.answerable).toBeUndefined();
    expect(rows[1]).not.toHaveProperty('answerable');
    expect(rows[2]).not.toHaveProperty('answerable');
  });

  it('★★ 上一版那份注册表（没有 `live()`）跳过它，别的单元照旧 —— 不抛、不整条读口一起瞎', () => {
    const stale = { current: () => [] } as unknown as LongTaskRegistry<LongTaskBase>;

    const rows = shellLongTaskRows(
      new Map<string, LongTaskRegistry<LongTaskBase>>([
        ['stale', stale],
        ['inventory', registry({ workspace: '/w/a', target: 'env-prod' })],
      ]),
    );

    expect(rows.map((row) => row.unit)).toEqual(['inventory']);
    expect(rows).toHaveLength(1);
  });

  it('★ 没有单元挂着长任务 ⇒ 空数组（左栏读到空就一个点都不画）', () => {
    expect(shellLongTaskRows(new Map())).toEqual([]);
  });

  it('★ 这条读口有自己的名字：外壳按它 bump 事实、浏览器按它取数', () => {
    expect(LONG_TASKS_ROUTE).toBe('long-tasks');
  });
});
