import { afterEach, describe, expect, it } from 'vitest';
import { createClientWindow, stubGlobals } from '../selfcheck/checks/client-scene.mjs';

afterEach(() => {
  delete globalThis.__wbSelfcheckSceneProbe;
});

describe('selfcheck client scene', () => {
  it('client window 收集模块加载回调并提供 localStorage 桩', () => {
    const scene = createClientWindow();
    expect(scene.boot()).toBeUndefined();
    const entry = { id: '@dsh-workbench/core' };
    scene.window.__ModuleLoader__.load(entry);
    expect(scene.boot()).toBe(entry);
    expect(scene.window.localStorage.getItem('k')).toBeNull();
    scene.window.localStorage.setItem('k', 7);
    expect(scene.window.localStorage.getItem('k')).toBe('7');
    scene.window.localStorage.removeItem('k');
    expect(scene.window.localStorage.getItem('k')).toBeNull();
  });

  it('stubGlobals 装上后拆桩会还原原属性并删除新增属性', () => {
    const restore = stubGlobals({ __wbSelfcheckSceneProbe: 42 });
    expect(globalThis.__wbSelfcheckSceneProbe).toBe(42);
    restore();
    expect('__wbSelfcheckSceneProbe' in globalThis).toBe(false);
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const restoreWindow = stubGlobals({ window: { marker: true } });
    expect(globalThis.window.marker).toBe(true);
    restoreWindow();
    expect(Object.getOwnPropertyDescriptor(globalThis, 'window')).toEqual(previous);
  });
});
