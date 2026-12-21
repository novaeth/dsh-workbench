import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WriteOutcome } from '@dsh-workbench/shared';

vi.mock('../market/use-module-versions', () => ({
  invalidateMarketSource: vi.fn(),
  refreshMarketSource: vi.fn(async () => undefined),
}));

import { invalidateMarketSource, refreshMarketSource } from '../market/use-module-versions';
import { afterMarketSourceWrite } from '../discover/source-refresh';

beforeEach(() => {
  vi.mocked(invalidateMarketSource).mockReset();
  vi.mocked(refreshMarketSource).mockReset();
  vi.mocked(refreshMarketSource).mockResolvedValue(undefined);
});

describe('模块来源动作成功后的市场重算', () => {
  it('★ 选中的模块来源变了：先作废旧结论，再重载发现页，最后按新模块来源重算', async () => {
    const events: string[] = [];
    vi.mocked(invalidateMarketSource).mockImplementation(() => { events.push('invalidate'); });
    vi.mocked(refreshMarketSource).mockImplementation(async () => { events.push('refresh'); });

    const changed = await afterMarketSourceWrite('s1', { ok: true, value: { selected: 's2' } }, async (flag) => {
      events.push(`reload:${String(flag)}`);
    });

    expect(changed).toBe(true);
    expect(events).toEqual(['invalidate', 'reload:true', 'refresh']);
  });

  it('★ 删除当前模块来源清空选中：同样作废并按空模块来源重算', async () => {
    const changed = await afterMarketSourceWrite('s1', { ok: true, value: { selected: null } }, async () => undefined);
    expect(changed).toBe(true);
    expect(invalidateMarketSource).toHaveBeenCalledTimes(1);
    expect(refreshMarketSource).toHaveBeenCalledTimes(1);
  });

  it('★ 没有选中时首次启用或只读化一个模块来源：选中变化也触发重算', async () => {
    await afterMarketSourceWrite(null, { ok: true, value: { selected: 'fresh' } }, async () => undefined);
    expect(invalidateMarketSource).toHaveBeenCalledTimes(1);
    expect(refreshMarketSource).toHaveBeenCalledTimes(1);
  });

  it('选中项没变：不碰旧结论，也不额外重算', async () => {
    const reload = vi.fn(async () => undefined);
    const changed = await afterMarketSourceWrite('s1', { ok: true, value: { selected: 's1' } }, reload);

    expect(changed).toBe(false);
    expect(reload).toHaveBeenCalledWith(false);
    expect(invalidateMarketSource).not.toHaveBeenCalled();
    expect(refreshMarketSource).not.toHaveBeenCalled();
  });

  it('动作失败：不重载也不重算', async () => {
    const reload = vi.fn(async () => undefined);
    const outcome: WriteOutcome<unknown> = { ok: false, message: '写失败' };
    const changed = await afterMarketSourceWrite('s1', outcome, reload);

    expect(changed).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    expect(invalidateMarketSource).not.toHaveBeenCalled();
    expect(refreshMarketSource).not.toHaveBeenCalled();
  });
});
