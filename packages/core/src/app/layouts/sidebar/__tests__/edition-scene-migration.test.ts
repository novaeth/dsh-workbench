import { describe, expect, it, vi } from 'vitest';
import type { DshClientContext } from '@dsh-workbench/shared';
import { createSidebarEditionBoot } from '../sidebar-edition-boot';
import { marketEntryDotOf } from '../../market/market/MarketEntryGlyph';

function ctxOf(present: boolean): DshClientContext {
  return {
    effect: () => () => undefined,
    slots: {
      entriesOfSlot: () => (present ? [{ id: 'ui-sidebar' }] : []),
      spec: () => ({}),
      subscribe: () => () => undefined,
    },
  } as unknown as DshClientContext;
}

async function registered(preferred: 'official' | 'custom', present: boolean): Promise<boolean> {
  const register = vi.fn();
  createSidebarEditionBoot({
    ctx: ctxOf(present),
    register,
    read: () => Promise.resolve({ edition: 'official', preferred }),
    storage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
    reload: () => undefined,
  }).start();
  await Promise.resolve();
  await Promise.resolve();
  return register.mock.calls.length > 0;
}

describe('官方与自定义场景迁到单测', () => {
  it('★ 自定义档：注册我们的左栏；有新版本就点一个 warning 点（原 edition-footer-and-badge）', async () => {
    expect(await registered('custom', false)).toBe(true);
    expect(marketEntryDotOf({ labelKey: 'panels.market.hasNew', tone: 'warning' })).toBe('warning');
  });

  it('★ 自定义档、没有新版本：只有左栏入口，不点（原 edition-footer-only）', async () => {
    expect(await registered('custom', false)).toBe(true);
    expect(marketEntryDotOf(null)).toBeNull();
  });

  it('★ 官方档、有新版本：不抢座位，只点入口（原 edition-badge-only）', async () => {
    expect(await registered('official', true)).toBe(false);
    expect(marketEntryDotOf({ labelKey: 'panels.market.hasProblem', tone: 'danger' })).toBe('error');
  });

  it('★ 官方档、没有新版本：安静（原 edition-quiet）', async () => {
    expect(await registered('official', true)).toBe(false);
    expect(marketEntryDotOf(null)).toBeNull();
  });
});
