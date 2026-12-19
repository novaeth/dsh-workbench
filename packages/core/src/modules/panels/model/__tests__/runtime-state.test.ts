import { describe, expect, it } from 'vitest';
import { createDiyState } from '../runtime-state';

describe('DiyState：插件实例状态容器', () => {
  it('两个实例不共享门禁、录制与 live 租约', () => {
    const a = createDiyState();
    const b = createDiyState();
    a.gates.set('k', {} as never);
    a.record.remember('p1', 'https://site.example/form');

    expect(a.gates.get('k')).toBeDefined();
    expect(b.gates.get('k')).toBeUndefined();
    expect(a.record.retained()).toEqual({ tab: 'p1', site: 'https://site.example/form' });
    expect(b.record.retained()).toBeNull();
  });

  it('dispose 先停 live、再收录制、最后清门禁；之后不能再起捕获', async () => {
    const state = createDiyState();
    state.gates.set('k', {} as never);
    state.record.remember('p1');

    state.dispose();

    expect(state.gates.get('k')).toBeUndefined();
    expect(state.record.tab()).toBeUndefined();
    await expect(
      state.live.start({ seam: {} as never, command: '', session: 's', file: '/tmp/nope.jsonl' }),
    ).rejects.toThrow('已卸载');
  });
});
