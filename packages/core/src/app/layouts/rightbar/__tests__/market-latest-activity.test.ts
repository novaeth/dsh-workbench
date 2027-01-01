import { describe, expect, it } from 'vitest';
import { newestActivityOf } from '../../market/market-rows/market-latest-activity';

interface Sample {
  readonly requestId: string;
  readonly startedAt: number;
  readonly key: string;
}

const entry = (key: string, startedAt: number, requestId: string): Sample => ({ key, startedAt, requestId });

const byKey = (one: Sample): string => one.key;

describe('newestActivityOf', () => {
  it('每组取 startedAt 最大的一条', () => {
    const newest = newestActivityOf([entry('a', 1, 'r1'), entry('a', 3, 'r3'), entry('a', 2, 'r2')], byKey);
    expect(newest.get('a')?.requestId).toBe('r3');
  });

  it('同刻取 requestId 更大的一条', () => {
    const newest = newestActivityOf([entry('a', 5, 'r2'), entry('a', 5, 'r9')], byKey);
    expect(newest.get('a')?.requestId).toBe('r9');
  });

  it('后出现的低 requestId 不顶替同刻先到的那条', () => {
    const newest = newestActivityOf([entry('a', 5, 'r9'), entry('a', 5, 'r2')], byKey);
    expect(newest.get('a')?.requestId).toBe('r9');
  });

  it('多键互不影响，Map 保留首次出现的键顺序', () => {
    const newest = newestActivityOf(
      [entry('a', 1, 'r1'), entry('b', 2, 'r2'), entry('a', 4, 'r4'), entry('c', 3, 'r3')],
      byKey,
    );
    expect([...newest.keys()]).toEqual(['a', 'b', 'c']);
    expect(newest.get('a')?.requestId).toBe('r4');
    expect(newest.get('b')?.requestId).toBe('r2');
    expect(newest.get('c')?.requestId).toBe('r3');
  });

  it('空集合返回空 Map', () => {
    expect(newestActivityOf([], byKey).size).toBe(0);
  });

  it('接受 Map.values() 这类 Iterable', () => {
    const source = new Map<string, Sample>([
      ['r1', entry('a', 1, 'r1')],
      ['r2', entry('a', 2, 'r2')],
    ]);
    const newest = newestActivityOf(source.values(), byKey);
    expect(newest.get('a')?.requestId).toBe('r2');
  });
});
