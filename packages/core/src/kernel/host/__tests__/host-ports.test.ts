import { describe, expect, it } from 'vitest';
import { PANEL_STATE_SERVICE } from '@dsh-workbench/shared/host-internal/runtime';
import { UNITS_SERVICE } from '@dsh-workbench/shared/host-internal/unit';
import { createPanelStateStore } from '@dsh-workbench/shared/host-internal/unit';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/dsh';
import { portOf, providePort } from '../host-ports';

describe('宿主具名口：唯一取口与唯一提供口', () => {
  it('★ portOf 把键与 strict 原样交给 ctx.get，缺口回 undefined', () => {
    const calls: Array<{ readonly key: string; readonly strict: boolean | undefined }> = [];
    const store = createPanelStateStore();
    const ctx = {
      get(key: string, strict?: boolean) {
        calls.push({ key, strict });
        return key === PANEL_STATE_SERVICE ? store : undefined;
      },
    } as unknown as DshHostContext;

    expect(portOf(ctx, PANEL_STATE_SERVICE)).toBe(store);
    expect(portOf(ctx, PANEL_STATE_SERVICE, false)).toBe(store);
    expect(portOf(ctx, UNITS_SERVICE)).toBeUndefined();
    expect(calls).toEqual([
      { key: PANEL_STATE_SERVICE, strict: undefined },
      { key: PANEL_STATE_SERVICE, strict: false },
      { key: UNITS_SERVICE, strict: undefined },
    ]);
  });

  it('★ providePort 把值交给 ctx.provide', () => {
    const provided: Array<{ readonly key: string; readonly value: unknown }> = [];
    const ctx = {
      provide(key: string, value: unknown) {
        provided.push({ key, value });
      },
    } as unknown as DshHostContext;
    const store = createPanelStateStore();

    providePort(ctx, PANEL_STATE_SERVICE, store);

    expect(provided).toEqual([{ key: PANEL_STATE_SERVICE, value: store }]);
  });
});