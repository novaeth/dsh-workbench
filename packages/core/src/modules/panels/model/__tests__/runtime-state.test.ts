import { describe, expect, it } from 'vitest';
import { createHeldNotices } from '@/shared/api/host/diy/held-notices';
import { hostRuntimeOf } from '@/shared/api/host/runtime/host-runtime';
import { noticeMessage } from '@/shared/api/host/unit/notice';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/dsh';
import { createWorkbenchState, mountWorkbenchState, WORKBENCH_STATE } from '../runtime-state';
import { fakeBrowserBridgeOf } from '../../__tests__/fake-browser-bridge';

function lifecycleCtx() {
  const effects: Array<() => void> = [];
  const provided = new Map<string, unknown>();
  const ctx = {
    provide: (key: string, value: unknown) => {
      provided.set(key, value);
      return () => {};
    },
    get: (key: string) => provided.get(key),
    effect: (register: () => () => void) => {
      effects.push(register());
      return () => {};
    },
  } as unknown as DshHostContext;
  return {
    ctx,
    run: () => {
      for (const dispose of effects.splice(0)) dispose();
    },
  };
}

describe('DiyState：插件实例状态容器', () => {
  it('两个实例不共享门禁、录制与 live 租约', () => {
    const a = createWorkbenchState();
    const b = createWorkbenchState();
    a.gates.set('k', {} as never);
    a.record.remember('p1', 'https://site.example/form');

    expect(a.gates.get('k')).toBeDefined();
    expect(b.gates.get('k')).toBeUndefined();
    expect(a.record.retained()).toEqual({ tab: 'p1', site: 'https://site.example/form' });
    expect(b.record.retained()).toBeNull();
  });

  it('dispose 先停 live、再收录制、最后清门禁；之后不能再起捕获', async () => {
    const state = createWorkbenchState();
    state.gates.set('k', {} as never);
    state.record.remember('p1');

    state.dispose();

    expect(state.gates.get('k')).toBeUndefined();
    expect(state.record.tab()).toBeUndefined();
    await expect(
      state.live.start({ bridge: fakeBrowserBridgeOf({} as never), session: 's', file: '/tmp/nope.jsonl' }),
    ).rejects.toThrow('已卸载');
  });

  it('★★ 卸载时把挂起的通知转交宿主，remount 后只取一次', () => {
    const fallback = createHeldNotices();
    const state = createWorkbenchState({ fallbackHeld: fallback });
    state.held.hold('s1', noticeMessage('调试通知', '调试'));

    state.dispose();

    expect(fallback.take('s1')).toHaveLength(1);
    expect(fallback.take('s1')).toHaveLength(0);
    const next = createWorkbenchState({ fallbackHeld: fallback });
    expect(next.held.take('s1')).toHaveLength(0);
    next.dispose();
  });

  it('两个实例的长任务提醒去重各走各的', () => {
    const a = createWorkbenchState();
    const b = createWorkbenchState();

    expect(a.noticers.forUnit('demo')).not.toBe(b.noticers.forUnit('demo'));

    a.dispose();
    b.dispose();
  });

  it('★★ apply 生命周期：mount → unmount → remount，门禁清空、挂起通知转交', () => {
    const a = lifecycleCtx();
    const first = mountWorkbenchState(a.ctx);
    first.gates.set('k', {} as never);
    first.held.hold('s1', noticeMessage('卸载前挂起', '调试'));
    expect(a.ctx.get(WORKBENCH_STATE)).toBe(first);

    a.run();

    const b = lifecycleCtx();
    const second = mountWorkbenchState(b.ctx);
    expect(second.gates.get('k')).toBeUndefined();
    const queued = [...second.held.take('s1'), ...hostRuntimeOf(a.ctx).heldNotices.take('s1')];
    expect(queued).toHaveLength(1);
    expect(hostRuntimeOf(a.ctx).heldNotices.take('s1')).toHaveLength(0);
    b.run();
  });

  it('★★ 卸载时一处清理失败只记日志，后面的步骤照做', () => {
    const warnings: string[] = [];
    const state = createWorkbenchState({ logger: { warn: (message) => warnings.push(message) } });
    state.gates.set('k', {} as never);
    state.live.stopAll = () => {
      throw new Error('定时器停不下');
    };

    state.dispose();
    state.dispose();

    expect(warnings[0]).toContain('定时器停不下');
    expect(state.gates.get('k')).toBeUndefined();
  });

  it('★ 宿主待投递通知有界：超出上限丢最旧并记一条诊断', () => {
    const records: unknown[] = [];
    const store = createHeldNotices({
      limit: 2,
      diag: () => ({ record: (input: unknown) => records.push(input) }) as never,
    });
    const first = noticeMessage('一', '一');
    const second = noticeMessage('二', '二');
    const third = noticeMessage('三', '三');

    store.hold('s1', first);
    store.hold('s1', second);
    store.hold('s1', third);

    expect(store.take('s1')).toEqual([second, third]);
    expect(records).toHaveLength(1);
  });
});
