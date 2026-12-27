import { describe, expect, it } from 'vitest';
import { createDshColumnSource } from '../runtime/dsh-column-source';

function fakeWatch() {
  const listeners = new Set<() => void>();
  return {
    watch: {
      subscribe(listener: () => void) {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
    emit() {
      for (const listener of [...listeners]) listener();
    },
    count: () => listeners.size,
  };
}

describe('createDshColumnSource（官方列开合：事件驱动，不轮询）', () => {
  it('起手读一次；源一响才复查，值变了才通知', () => {
    let open = true;
    const layout = fakeWatch();
    const mounted = fakeWatch();
    const source = createDshColumnSource(() => open, [layout.watch, mounted.watch]);
    expect(source.getSnapshot()).toBe(true);
    expect(layout.count()).toBe(0);
    expect(mounted.count()).toBe(0);

    let notified = 0;
    const off = source.subscribe(() => {
      notified += 1;
    });
    expect(layout.count()).toBe(1);
    expect(mounted.count()).toBe(1);

    open = false;
    layout.emit();
    expect(source.getSnapshot()).toBe(false);
    expect(notified).toBe(1);

    mounted.emit();
    expect(notified).toBe(1);
    off();
  });

  it('多个订阅者共用一组订阅；最后一个人走就全退', () => {
    const layout = fakeWatch();
    const source = createDshColumnSource(() => false, [layout.watch]);
    const offA = source.subscribe(() => {});
    const offB = source.subscribe(() => {});
    expect(layout.count()).toBe(1);
    offA();
    expect(layout.count()).toBe(1);
    offB();
    expect(layout.count()).toBe(0);
  });

  it('没人订阅时发生变化，重新订阅会补读并通知', () => {
    let open = true;
    const layout = fakeWatch();
    const source = createDshColumnSource(() => open, [layout.watch]);
    const off = source.subscribe(() => {});
    off();
    open = false;
    expect(source.getSnapshot()).toBe(true);

    let notified = 0;
    const again = source.subscribe(() => {
      notified += 1;
    });
    expect(source.getSnapshot()).toBe(false);
    expect(notified).toBe(1);
    again();
  });
});
