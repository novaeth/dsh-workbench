import { afterEach, describe, expect, it, vi } from 'vitest';
import { createManualTimers } from '../../testing/timers.js';

vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({
  writeClipboard: vi.fn(async () => true),
}));

import { writeClipboard } from '@deepseek-ai/dsh-client-ui-primitives';
import { COPIED_MS, createCopyFlash } from '../copy-flash.js';

afterEach(() => {
  vi.clearAllMocks();
});

describe('复制一下亮一会儿再复原', () => {
  it('★ 成功：先亮，到点复原', async () => {
    const timers = createManualTimers();
    const seen: boolean[] = [];
    const flash = createCopyFlash(1500, timers);

    flash.copy('提示词', (copied) => seen.push(copied));
    await Promise.resolve();
    await Promise.resolve();
    expect(seen).toEqual([true]);

    timers.advance(1500);
    expect(seen).toEqual([true, false]);
    flash.dispose();
  });

  it('★ 复制没成功：按钮不动（不假装复制了）', async () => {
    vi.mocked(writeClipboard).mockResolvedValueOnce(false);
    const seen: boolean[] = [];
    const flash = createCopyFlash(1500, createManualTimers());

    flash.copy('提示词', (copied) => seen.push(copied));
    await Promise.resolve();
    await Promise.resolve();
    expect(seen).toEqual([]);
    flash.dispose();
  });

  it('★ 连续点两次：只有一条计时器，旧的不再回调', async () => {
    const timers = createManualTimers();
    const seen: boolean[] = [];
    const flash = createCopyFlash(1500, timers);

    flash.copy('第一次', (copied) => seen.push(copied));
    await Promise.resolve();
    await Promise.resolve();
    flash.copy('第二次', (copied) => seen.push(copied));
    await Promise.resolve();
    await Promise.resolve();
    timers.advance(1500);

    expect(seen).toEqual([true, true, false]);
    expect(timers.pending()).toBe(0);
    flash.dispose();
  });

  it('★ 默认时长只有一档：不传 ms 也按 COPIED_MS 复位', async () => {
    const timers = createManualTimers();
    expect(COPIED_MS).toBe(1500);
    const seen: boolean[] = [];
    const flash = createCopyFlash(undefined, timers);

    flash.copy('提示词', (copied) => seen.push(copied));
    await Promise.resolve();
    await Promise.resolve();
    timers.advance(1499);
    expect(seen).toEqual([true]);
    timers.advance(1);
    expect(seen).toEqual([true, false]);
    flash.dispose();
  });

  it('★ dispose 之后到点不再回调（组件已卸载）', async () => {
    const timers = createManualTimers();
    const seen: boolean[] = [];
    const flash = createCopyFlash(1500, timers);

    flash.copy('提示词', (copied) => seen.push(copied));
    await Promise.resolve();
    await Promise.resolve();
    flash.dispose();
    timers.advance(1500);

    expect(seen).toEqual([true]);
    expect(timers.pending()).toBe(0);
  });
});
