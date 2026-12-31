import { describe, expect, it } from 'vitest';
import {
  createLocalSnapshotStore,
  flagStore,
  rawKey,
  type LocalSnapshotPersistence,
} from '../runtime/browser-prefs';

function memoryPersistence(initial: Record<string, string> = {}): {
  readonly persistence: LocalSnapshotPersistence;
  readonly data: Map<string, string>;
  readonly writes: Array<[string, string | null]>;
} {
  const data = new Map(Object.entries(initial));
  const writes: Array<[string, string | null]> = [];
  const persistence: LocalSnapshotPersistence = {
    read: (key) => data.get(key) ?? null,
    write: (key, value) => {
      writes.push([key, value]);
      if (value === null) data.delete(key);
      else data.set(key, value);
    },
  };
  return { persistence, data, writes };
}

describe('browser-prefs：快照 / 布尔旗标 / 原文三种形状共用一份持久化接缝', () => {
  it('★ 快照：坏值回落、写入 JSON、值没变不重复写也不通知', () => {
    const { persistence, data, writes } = memoryPersistence({ list: 'not json' });
    const store = createLocalSnapshotStore('list', (text) => {
      if (text === null) return ['default'];
      try {
        return JSON.parse(text) as string[];
      } catch {
        return ['default'];
      }
    }, persistence);
    let notified = 0;
    store.subscribe(() => {
      notified += 1;
    });

    const initial = store.getSnapshot();
    expect(initial).toEqual(['default']);
    store.setSnapshot(initial);
    expect(writes).toEqual([]);
    store.setSnapshot(['a']);
    expect(data.get('list')).toBe('["a"]');
    expect(notified).toBe(1);
  });

  it('★ 布尔旗标：没存过用默认，只有字面量 true 算真，脏值按假', () => {
    const { persistence, data } = memoryPersistence();
    const on = flagStore('on', true, persistence);
    expect(on.getSnapshot()).toBe(true);
    on.setSnapshot(false);
    expect(data.get('on')).toBe('false');
    expect(on.getSnapshot()).toBe(false);

    const dirty = flagStore('dirty', true, memoryPersistence({ dirty: 'yes' }).persistence);
    expect(dirty.getSnapshot()).toBe(false);
    const missing = flagStore('missing', true, memoryPersistence().persistence);
    expect(missing.getSnapshot()).toBe(true);
  });

  it('★ 原文：null 删键，非空原样读写，不走 JSON 引号', () => {
    const { persistence, data } = memoryPersistence();
    const raw = rawKey('raw', persistence);
    raw.write('https://r.example/');
    expect(data.get('raw')).toBe('https://r.example/');
    expect(raw.read()).toBe('https://r.example/');
    raw.write(null);
    expect(data.has('raw')).toBe(false);
  });
});
