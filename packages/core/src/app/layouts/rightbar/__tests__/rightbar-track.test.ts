import { describe, expect, it } from 'vitest';
import { createRightbarTrack } from '../runtime/rightbar-track';

interface State {
  shown: boolean;
  track: boolean;
  fullscreen: boolean;
}

function fakeLayout() {
  let state: State = { shown: false, track: false, fullscreen: false };
  const listeners = new Set<() => void>();
  let opens = 0;
  let closes = 0;
  const notify = (): void => {
    for (const listener of [...listeners]) listener();
  };
  const layout = {
    panelInfo: {
      subscribe(listener: () => void) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    openRightbar(track: boolean, fullscreen: boolean) {
      opens += 1;
      state = { shown: true, track, fullscreen };
      notify();
    },
    closeRightbar() {
      closes += 1;
      state = { shown: false, track: false, fullscreen: false };
      notify();
    },
  };
  return {
    layout,
    state: () => state,
    counts: () => ({ opens, closes }),
  };
}

async function settle(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('createRightbarTrack（工作台占着右栏时，轨道由工作台说了算）', () => {
  it('★ 展开后上游把轨道关了：下一拍按工作台状态重新撑开', async () => {
    const fake = fakeLayout();
    const track = createRightbarTrack(fake.layout);

    track.apply({ shown: true, track: true, fullscreen: false });
    expect(fake.state()).toEqual({ shown: true, track: true, fullscreen: false });

    fake.layout.closeRightbar();
    await settle();
    expect(fake.state()).toEqual({ shown: true, track: true, fullscreen: false });
    expect(fake.counts()).toEqual({ opens: 2, closes: 1 });

    await settle();
    expect(fake.counts()).toEqual({ opens: 2, closes: 1 });
  });

  it('★ 自己的撑开动作会触发上游同步：上游当场又关掉时，收尾后再补一次', async () => {
    const fake = fakeLayout();
    let oppose = true;
    fake.layout.panelInfo.subscribe(() => {
      if (!oppose || !fake.state().shown) return;
      oppose = false;
      fake.layout.closeRightbar();
    });
    const track = createRightbarTrack(fake.layout);

    track.apply({ shown: true, track: true, fullscreen: false });
    expect(fake.state().shown).toBe(false);

    await settle();
    expect(fake.state()).toEqual({ shown: true, track: true, fullscreen: false });
    expect(fake.counts()).toEqual({ opens: 2, closes: 1 });

    await settle();
    expect(fake.counts()).toEqual({ opens: 2, closes: 1 });
  });

  it('工作台收起时，上游擅自撑开也会被按回去', async () => {
    const fake = fakeLayout();
    const track = createRightbarTrack(fake.layout);

    track.apply({ shown: false, track: false, fullscreen: false });
    fake.layout.openRightbar(true, false);
    await settle();
    expect(fake.state()).toEqual({ shown: false, track: false, fullscreen: false });
  });

  it('全屏展示按工作台口供上报（占轨 + 全屏分别记录）', async () => {
    const fake = fakeLayout();
    const track = createRightbarTrack(fake.layout);

    track.apply({ shown: true, track: true, fullscreen: true });
    expect(fake.state()).toEqual({ shown: true, track: true, fullscreen: true });
  });

  it('交还右栏或卸载后不再抢轨道，挂起的补偿也作废', async () => {
    const fake = fakeLayout();
    const track = createRightbarTrack(fake.layout);

    track.apply({ shown: true, track: true, fullscreen: false });
    fake.layout.closeRightbar();
    track.release();
    await settle();
    expect(fake.state().shown).toBe(false);

    fake.layout.openRightbar(true, false);
    track.release();
    await settle();
    expect(fake.state().shown).toBe(true);

    track.dispose();
    fake.layout.closeRightbar();
    await settle();
    expect(fake.state().shown).toBe(false);
  });
});
