import { afterEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEY_RIGHTBAR_WIDTH } from '@dsh-workbench/shared';
import {
  adoptRightbarWidth,
  legacyRightbarWidth,
  nativeRightbarWidth,
  parseRightbarWidth,
  RIGHTBAR_DEFAULT_WIDTH,
  RIGHTBAR_WIDTH_MAX,
  seedRightbarWidth,
} from '../shell/rightbar-width';

const NATIVE_KEY = 'dsh.layout.widths';

function memoryStorage(entries: Record<string, string> = {}) {
  const data = new Map(Object.entries(entries));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
}

function stubStorage(entries: Record<string, string> = {}) {
  const storage = memoryStorage(entries);
  vi.stubGlobal('window', { localStorage: storage });
  return storage;
}

function nativeSaved(px: number): string {
  return JSON.stringify({ sidebar: 280, rightbar: px });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('parseRightbarWidth / legacyRightbarWidth（旧键读法）', () => {
  it('像素值取整并收上界，脏值当没存', () => {
    expect(parseRightbarWidth('612.4')).toBe(612);
    expect(parseRightbarWidth(' 720 ')).toBe(720);
    expect(parseRightbarWidth(String(RIGHTBAR_WIDTH_MAX + 1))).toBe(RIGHTBAR_WIDTH_MAX);
    for (const raw of [null, '', 'abc', '0', '-1', 'NaN']) expect(parseRightbarWidth(raw)).toBeNull();
  });

  it('旧键读得到；localStorage 拒绝也不崩', () => {
    stubStorage({ [STORAGE_KEY_RIGHTBAR_WIDTH]: '612' });
    expect(legacyRightbarWidth()).toBe(612);
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => {
          throw new Error('denied');
        },
      },
    });
    expect(legacyRightbarWidth()).toBeNull();
  });
});

describe('nativeRightbarWidth（dsh.layout.widths 是唯一宽度真相）', () => {
  it('有 rightbar 数字就认', () => {
    stubStorage({ [NATIVE_KEY]: nativeSaved(409) });
    expect(nativeRightbarWidth()).toBe(409);
  });

  it('没键 / 坏 JSON / 非对象 / rightbar 不是数字 → 都当没存', () => {
    stubStorage();
    expect(nativeRightbarWidth()).toBeNull();
    for (const raw of ['not-json', 'null', '[]', '{}', '{"rightbar":"409"}', '{"rightbar":null}']) {
      stubStorage({ [NATIVE_KEY]: raw });
      expect(nativeRightbarWidth()).toBeNull();
    }
  });

  it('localStorage 拒绝也不崩', () => {
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => {
          throw new Error('denied');
        },
      },
    });
    expect(nativeRightbarWidth()).toBeNull();
  });
});

describe('adoptRightbarWidth（启动时清掉已被原生取代的旧键）', () => {
  it('原生已有宽度：删掉旧键', () => {
    const storage = stubStorage({ [NATIVE_KEY]: nativeSaved(409), [STORAGE_KEY_RIGHTBAR_WIDTH]: '612' });
    adoptRightbarWidth();
    expect(storage.data.has(STORAGE_KEY_RIGHTBAR_WIDTH)).toBe(false);
    expect(storage.data.get(NATIVE_KEY)).toBe(nativeSaved(409));
  });

  it('原生没有：旧键留着等首开迁移', () => {
    const storage = stubStorage({ [STORAGE_KEY_RIGHTBAR_WIDTH]: '612' });
    adoptRightbarWidth();
    expect(storage.data.get(STORAGE_KEY_RIGHTBAR_WIDTH)).toBe('612');
  });

  it('两边都没有或 localStorage 拒绝都不崩', () => {
    expect(() => adoptRightbarWidth()).not.toThrow();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => {
          throw new Error('denied');
        },
        removeItem: () => {
          throw new Error('denied');
        },
      },
    });
    expect(() => adoptRightbarWidth()).not.toThrow();
  });
});

describe('seedRightbarWidth（原生没记录时首开 seed 一次）', () => {
  it('原生已有宽度：不碰写口，顺手清旧键', () => {
    const calls: number[] = [];
    const storage = stubStorage({ [NATIVE_KEY]: nativeSaved(409), [STORAGE_KEY_RIGHTBAR_WIDTH]: '612' });
    seedRightbarWidth({ setRightbar: (px) => calls.push(px) });
    expect(calls).toEqual([]);
    expect(storage.data.has(STORAGE_KEY_RIGHTBAR_WIDTH)).toBe(false);
  });

  it('原生没有、旧键有：seed 旧宽度，dsh 记下后清旧键', () => {
    const calls: number[] = [];
    const storage = stubStorage({ [STORAGE_KEY_RIGHTBAR_WIDTH]: '612' });
    seedRightbarWidth({
      setRightbar: (px) => {
        calls.push(px);
        storage.setItem(NATIVE_KEY, nativeSaved(px));
      },
    });
    expect(calls).toEqual([612]);
    expect(storage.data.get(NATIVE_KEY)).toBe(nativeSaved(612));
    expect(storage.data.has(STORAGE_KEY_RIGHTBAR_WIDTH)).toBe(false);
  });

  it('两边都没有：给 420 默认，不写旧键', () => {
    const calls: number[] = [];
    const storage = stubStorage();
    seedRightbarWidth({
      setRightbar: (px) => {
        calls.push(px);
        storage.setItem(NATIVE_KEY, nativeSaved(px));
      },
    });
    expect(calls).toEqual([RIGHTBAR_DEFAULT_WIDTH]);
    expect(storage.data.has(STORAGE_KEY_RIGHTBAR_WIDTH)).toBe(false);
  });

  it('旧键 seed 后原生还没记下：旧键留着，下次还能用', () => {
    const calls: number[] = [];
    const storage = stubStorage({ [STORAGE_KEY_RIGHTBAR_WIDTH]: '612' });
    seedRightbarWidth({ setRightbar: (px) => calls.push(px) });
    expect(calls).toEqual([612]);
    expect(storage.data.get(STORAGE_KEY_RIGHTBAR_WIDTH)).toBe('612');
  });

  it('写口不存在或没有 panels：不崩，也不清旧键', () => {
    const storage = stubStorage({ [STORAGE_KEY_RIGHTBAR_WIDTH]: '612' });
    expect(() => seedRightbarWidth(undefined)).not.toThrow();
    expect(() => seedRightbarWidth({})).not.toThrow();
    expect(storage.data.get(STORAGE_KEY_RIGHTBAR_WIDTH)).toBe('612');
  });
});
