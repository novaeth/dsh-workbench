import { describe, expect, it, vi } from 'vitest';
import { createCapabilityReadBook } from '../runtime/capability-read-book';

function deferred<T>(): { readonly promise: Promise<T>; resolve(value: T): void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('开票', () => {
  it('序号逐张递增，票带开票时的 epoch 与 force', () => {
    const book = createCapabilityReadBook();
    const first = book.open(false);
    const second = book.open(true);
    const third = book.open(false);
    expect([first.seq, second.seq, third.seq]).toEqual([1, 2, 3]);
    expect([first.force, second.force, third.force]).toEqual([false, true, false]);
    expect([first.epoch, second.epoch, third.epoch]).toEqual([0, 0, 0]);
    expect(book.epoch()).toBe(0);
  });
});

describe('落地裁决', () => {
  it('epoch 变了：强票弱票一并作废', () => {
    const book = createCapabilityReadBook();
    const weak = book.open(false);
    const strong = book.open(true);
    book.bumpEpoch();
    expect(book.epoch()).toBe(1);
    expect(book.mayLand(weak)).toBe(false);
    expect(book.mayLand(strong)).toBe(false);
  });

  it('弱票比最新的强票还早 → 不许落地', () => {
    const book = createCapabilityReadBook();
    const weak = book.open(false);
    book.open(true);
    expect(book.mayLand(weak)).toBe(false);
  });

  it('弱票排在强票之后 → 许落地', () => {
    const book = createCapabilityReadBook();
    const strong = book.open(true);
    const weak = book.open(false);
    expect(book.mayLand(weak)).toBe(true);
    expect(book.mayLand(strong)).toBe(true);
  });

  it('弱票不晚于上次强读落地的水印 → 不许落地（即使它排在强票之后）', () => {
    const book = createCapabilityReadBook();
    const strong = book.open(true);
    const weak = book.open(false);
    book.landed(strong);
    expect(book.mayLand(weak)).toBe(false);
  });

  it('强读落地把水印推到当下的总序号，不是自己那张票的序号', () => {
    const book = createCapabilityReadBook();
    const strong = book.open(true);
    const weak = book.open(false);
    const newer = book.open(false);
    book.landed(strong);
    expect(book.mayLand(weak)).toBe(false);
    expect(book.mayLand(newer)).toBe(false);
    const later = book.open(false);
    expect(book.mayLand(later)).toBe(true);
  });

  it('弱票落地不推水印', () => {
    const book = createCapabilityReadBook();
    const weak = book.open(false);
    book.landed(weak);
    const later = book.open(false);
    expect(book.mayLand(later)).toBe(true);
  });

  it('强票不受水印影响：再老也能落地，只要 epoch 没变', () => {
    const book = createCapabilityReadBook();
    const strong = book.open(true);
    book.open(false);
    book.landed(book.open(true));
    expect(book.mayLand(strong)).toBe(true);
  });
});

describe('在飞共享（share）', () => {
  it('同 force 同 epoch：复用同一趟请求', async () => {
    const book = createCapabilityReadBook();
    const gate = deferred<string>();
    const load = vi.fn(() => gate.promise);
    const first = book.share(false, load);
    const second = book.share(false, load);
    expect(second).toBe(first);
    expect(load).toHaveBeenCalledTimes(1);
    gate.resolve('done');
    await expect(first).resolves.toBe('done');
  });

  it('force 不同：各跑各的', async () => {
    const book = createCapabilityReadBook();
    const load = vi.fn(async (force: boolean) => (force ? 'force' : 'cache'));
    const weak = book.share(false, load);
    const strong = book.share(true, load);
    expect(strong).not.toBe(weak);
    expect(load).toHaveBeenCalledTimes(2);
    expect(load).toHaveBeenNthCalledWith(1, false);
    expect(load).toHaveBeenNthCalledWith(2, true);
    await Promise.all([weak, strong]);
  });

  it('跨 epoch：不共享旧那一趟', async () => {
    const book = createCapabilityReadBook();
    const load = vi.fn(async () => 'done');
    const first = book.share(false, load);
    book.bumpEpoch();
    const second = book.share(false, load);
    expect(second).not.toBe(first);
    expect(load).toHaveBeenCalledTimes(2);
    await Promise.all([first, second]);
  });

  it('落地后清位：下一趟重新请求', async () => {
    const book = createCapabilityReadBook();
    const load = vi.fn(async () => 'done');
    await book.share(false, load);
    await book.share(false, load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('失败也清位：不把一趟失败一直挂在头上', async () => {
    const book = createCapabilityReadBook();
    const load = vi.fn(async () => {
      throw new Error('炸了');
    });
    await expect(book.share(false, load)).rejects.toThrow('炸了');
    await expect(book.share(false, load)).rejects.toThrow('炸了');
    expect(load).toHaveBeenCalledTimes(2);
  });
});

describe('reset', () => {
  it('epoch 加一、序号归零、水印与最新强票清掉、在飞共享放掉', async () => {
    const book = createCapabilityReadBook();
    const gate = deferred<string>();
    const load = vi.fn(() => gate.promise);
    const stale = book.open(false);
    const strong = book.open(true);
    book.landed(strong);
    const pending = book.share(false, load);
    expect(book.mayLand(stale)).toBe(false);
    book.reset();
    expect(book.epoch()).toBe(1);
    expect(book.mayLand(stale)).toBe(false);
    expect(book.open(true).seq).toBe(1);
    const weak = book.open(false);
    expect(book.mayLand(weak)).toBe(true);
    const next = book.share(false, load);
    expect(next).not.toBe(pending);
    expect(load).toHaveBeenCalledTimes(2);
    gate.resolve('done');
    await Promise.all([pending, next]);
  });
});