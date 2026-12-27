import { beforeEach, describe, expect, it, vi } from 'vitest';

const intents = vi.hoisted(() => {
  const order: string[] = [];
  return {
    order,
    invalidateCapabilities: vi.fn(() => {
      order.push('invalidate');
    }),
    readCapabilities: vi.fn(async (options: { readonly mode: string; readonly silent?: boolean }) => {
      order.push(`read:${options.mode}:${options.silent === true ? 'silent' : 'visible'}`);
    }),
    scheduleCapabilityReprobe: vi.fn(() => {
      order.push('schedule');
    }),
  };
});

vi.mock('@/shared/hooks/runtime/capability-store', () => ({
  invalidateCapabilities: intents.invalidateCapabilities,
  readCapabilities: intents.readCapabilities,
  scheduleCapabilityReprobe: intents.scheduleCapabilityReprobe,
}));

import { releaseGate } from '../gate-release';

beforeEach(() => {
  intents.order.length = 0;
  intents.invalidateCapabilities.mockClear();
  intents.readCapabilities.mockClear();
  intents.scheduleCapabilityReprobe.mockClear();
});

describe('gate 就绪 → 补读 capability 并回到工作台', () => {
  it('★ 放行先把在飞读数失效，再静默强探一次，最后排一次 3 秒复探', async () => {
    releaseGate({
      panelInfo: { getSnapshot: () => ({ activePanelId: null }) },
      selectPanel: vi.fn(),
    });
    await Promise.resolve();

    expect(intents.order).toEqual(['invalidate', 'read:force:silent', 'schedule']);
  });

  it('★ 放行时还停在插件页这类主面板就切回对话；本来就在对话不动', async () => {
    const select = vi.fn<(panelId: null) => void>();
    releaseGate({
      panelInfo: { getSnapshot: () => ({ activePanelId: 'plugins' }) },
      selectPanel: select,
    });
    await Promise.resolve();
    expect(select).toHaveBeenCalledWith(null);
    expect(intents.order).toEqual(['invalidate', 'read:force:silent', 'schedule']);

    select.mockClear();
    intents.order.length = 0;
    releaseGate({
      panelInfo: { getSnapshot: () => ({ activePanelId: null }) },
      selectPanel: select,
    });
    await Promise.resolve();
    expect(select).not.toHaveBeenCalled();
    expect(intents.order).toEqual(['invalidate', 'read:force:silent', 'schedule']);
  });
});
