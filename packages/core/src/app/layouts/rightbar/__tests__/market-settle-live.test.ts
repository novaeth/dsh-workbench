import { describe, expect, it } from 'vitest';
import type { WorkbenchSelfUpdate } from '@/kernel/contract/bundle-install';
import {
  awaitsReadBack,
  selfUpdateMark,
  selfUpdateNote,
  selfUpdateStop,
  selfUpdateSwapping,
  swapUntil,
} from '../market-settle';

const update = (state: WorkbenchSelfUpdate['state'], extra: Partial<WorkbenchSelfUpdate> = {}): WorkbenchSelfUpdate => ({
  state,
  ...extra,
});

describe('市场落地的读回判定', () => {
  it('swapUntil 只认工作台更新的 restart-required', () => {
    expect(swapUntil('update-workbench', 'restart-required', '1.2.0')).toBe('1.2.0');
    expect(swapUntil('update', 'restart-required', '1.2.0')).toBeUndefined();
    expect(swapUntil('update-workbench', 'applied', '1.2.0')).toBeUndefined();
  });

  it('awaitsReadBack 只对 applied 的写动作要求读回', () => {
    expect(awaitsReadBack('update', 'applied', undefined)).toBe(true);
    expect(awaitsReadBack('uninstall', 'applied', undefined)).toBe(true);
    expect(awaitsReadBack('update', 'restart-required', undefined)).toBe(false);
    expect(awaitsReadBack('dismiss-followup', 'applied', undefined)).toBe(false);
  });
});

describe('工作台自更新提示', () => {
  it('mark 把 queued / ok / pending-restart 分开', () => {
    expect(selfUpdateMark({ update: update('queued'), toldAt: null })).toMatchObject({ kind: 'queued' });
    expect(selfUpdateMark({ update: update('ok'), toldAt: null })).toMatchObject({ kind: 'ok' });
    expect(selfUpdateMark({ update: update('pending-restart'), toldAt: null })).toMatchObject({
      kind: 'pending-restart',
    });
  });

  it('note 对 ok 不出提示，对 queued 出排队提示', () => {
    expect(selfUpdateNote({ kind: 'ok' })).toBeUndefined();
    expect(selfUpdateNote({ kind: 'queued' })).toMatchObject({ key: 'panels.market.selfUpdateQueued' });
  });

  it('swapping 只在 queued / running 时为真', () => {
    expect(selfUpdateSwapping(update('queued'))).toBe(true);
    expect(selfUpdateSwapping(update('running'))).toBe(true);
    expect(selfUpdateSwapping(update('ok'))).toBe(false);
  });

  it('stop 只认与 until 一致且不早于 since 的失败', () => {
    expect(selfUpdateStop({ until: '1.2.0', since: undefined, update: update('failed', { to: '1.2.0' }) })).toMatchObject({
      kind: 'failed',
    });
    expect(selfUpdateStop({ until: '1.2.0', since: undefined, update: update('failed', { to: '1.3.0' }) })).toBeUndefined();
  });
});
