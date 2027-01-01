import { afterEach, describe, expect, it, vi } from 'vitest';
import { subscribe, visible } from '../visibility';

function fakeDocument(state: string) {
  const listeners = new Set<() => void>();
  return {
    visibilityState: state,
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
    dispatch: () => {
      for (const listener of listeners) listener();
    },
    size: () => listeners.size,
  };
}

describe('visibility', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('没有 document 时按可见返回，订阅为空操作', () => {
    expect(visible()).toBe(true);
    const off = subscribe(() => {});
    expect(() => off()).not.toThrow();
  });

  it('按 document.visibilityState 返回布尔值', () => {
    vi.stubGlobal('document', fakeDocument('hidden'));
    expect(visible()).toBe(false);
    vi.stubGlobal('document', fakeDocument('visible'));
    expect(visible()).toBe(true);
  });

  it('订阅在 visibilitychange 时通知，取消后摘掉监听', () => {
    const doc = fakeDocument('visible');
    vi.stubGlobal('document', doc);
    const listener = vi.fn();
    const off = subscribe(listener);
    doc.dispatch();
    expect(listener).toHaveBeenCalledTimes(1);
    off();
    expect(doc.size()).toBe(0);
    doc.dispatch();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
