import { describe, expect, it } from 'vitest';
import type { WorkbenchSelfUpdate } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import {
  selfUpdateMark,
  selfUpdateNote,
  selfUpdateStop,
  selfUpdateSwapping,
  swapUntil,
} from '../../market/market-state/market-settle';
import { awaitsReadBackOf } from '../../market/market-state/market-action-spec';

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

  it('awaitsReadBackOf 只对 applied 的写动作要求读回', () => {
    expect(awaitsReadBackOf('update', 'applied', undefined)).toBe(true);
    expect(awaitsReadBackOf('uninstall', 'applied', undefined)).toBe(true);
    expect(awaitsReadBackOf('update-bundle', 'applied', undefined)).toBe(false);
    expect(awaitsReadBackOf('update-bundle', 'applied', '1.2.0')).toBe(true);
    expect(awaitsReadBackOf('install-version', 'applied', undefined)).toBe(false);
    expect(awaitsReadBackOf('install-version', 'applied', '1.2.0')).toBe(true);
    expect(awaitsReadBackOf('update', 'restart-required', undefined)).toBe(false);
    expect(awaitsReadBackOf('dismiss-followup', 'applied', undefined)).toBe(false);
  });
});

describe('工作台自更新提示', () => {
  it('mark 只认 ok / pending-restart / 失败：排队那条不再上屏', () => {
    expect(selfUpdateMark({ update: update('queued'), toldAt: null })).toBeUndefined();
    expect(selfUpdateMark({ update: update('ok'), toldAt: null })).toMatchObject({ kind: 'ok' });
    expect(selfUpdateMark({ update: update('pending-restart'), toldAt: null })).toMatchObject({
      kind: 'pending-restart',
    });
  });

  it('note 对 ok 不出提示，待重启只说重启', () => {
    expect(selfUpdateNote({ kind: 'ok' })).toBeUndefined();
    expect(selfUpdateNote({ kind: 'pending-restart' })).toMatchObject({
      key: 'panels.market.selfUpdatePendingRestart',
    });
  });

  it('swapping 只认 running（排队那条不算正在换）', () => {
    expect(selfUpdateSwapping(update('queued'))).toBe(false);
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
