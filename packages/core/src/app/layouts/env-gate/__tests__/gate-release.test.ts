import { describe, expect, it, vi } from 'vitest';

vi.mock('@/shared/hooks/runtime/capability-store', () => ({
  invalidateCapabilities: vi.fn(),
  readCapabilities: vi.fn(async () => undefined),
  scheduleCapabilityReprobe: vi.fn(),
}));

import { releaseGate } from '../gate-release';

function layoutOf(activePanelId: unknown, selectPanel: (panelId: null) => void) {
  return { panelInfo: { getSnapshot: () => ({ activePanelId }) }, selectPanel };
}

describe('启动页放行后回到工作台', () => {
  it('★ 放行时还停在插件页这类主面板就切回对话；本来就在对话不动', () => {
    const select = vi.fn<(panelId: null) => void>();
    releaseGate(layoutOf('plugins', select));
    expect(select).toHaveBeenCalledWith(null);
    select.mockClear();
    releaseGate(layoutOf(null, select));
    expect(select).not.toHaveBeenCalled();
  });
});
