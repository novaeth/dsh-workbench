import { describe, expect, it } from 'vitest';
import type { KeyboardEvent } from 'react';
import { activateSessionRow } from '../session/SessionRowChrome';

function keyEvent(key: string, patch: Record<string, unknown> = {}): {
  readonly event: KeyboardEvent<HTMLElement>;
  readonly prevented: () => boolean;
} {
  const target = { id: 'row' };
  let prevented = false;
  const event = {
    key,
    target,
    currentTarget: target,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    preventDefault: () => {
      prevented = true;
    },
    ...patch,
  } as unknown as KeyboardEvent<HTMLElement>;
  return { event, prevented: () => prevented };
}

describe('会话行共用行框：键盘激活一处判定', () => {
  it('★ Enter / Space 激活并拦住默认行为', () => {
    for (const key of ['Enter', ' ']) {
      const { event, prevented } = keyEvent(key);
      let opened = 0;
      activateSessionRow(event, () => {
        opened += 1;
      });
      expect(opened).toBe(1);
      expect(prevented()).toBe(true);
    }
  });

  it('子元素事件、修饰键、其他键都不激活', () => {
    const child = keyEvent('Enter', {
      target: { id: 'inner' },
      currentTarget: { id: 'row' },
    });
    const modified = keyEvent('Enter', { ctrlKey: true });
    const other = keyEvent('Escape');
    let opened = 0;
    for (const { event, prevented } of [child, modified, other]) {
      activateSessionRow(event, () => {
        opened += 1;
      });
      expect(prevented()).toBe(false);
    }
    expect(opened).toBe(0);
  });

  it('禁用时（菜单打开）不激活，也不拦默认行为', () => {
    const { event, prevented } = keyEvent('Enter');
    let opened = 0;
    activateSessionRow(event, () => {
      opened += 1;
    }, true);
    expect(opened).toBe(0);
    expect(prevented()).toBe(false);
  });
});
