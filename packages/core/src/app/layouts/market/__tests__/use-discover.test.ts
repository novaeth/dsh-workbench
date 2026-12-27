import { describe, expect, it } from 'vitest';
import type { DiscoverSourceRow } from '@dsh-workbench/shared/contract/protocol/market-index';
import { mergeKnownSources } from '../discover/use-discover';

function source(id: string): DiscoverSourceRow {
  return { id, label: id, kind: 'git', url: 'git@git.example:wb/' + id + '.git', writable: null };
}

describe('发现页成功 load 不许把传输偏好清空（原本无条件 transports:{}）', () => {
  it('★ load 只更新来源与选中，上一次记住的 transports 原样保留', () => {
    const merged = mergeKnownSources(
      { sources: [source('a')], selected: 'a', transports: { 'git.example': 'ssh' } },
      { sources: [source('a')], selected: 'a' },
    );

    expect(merged.transports).toEqual({ 'git.example': 'ssh' });
    expect(merged.selected).toBe('a');
    expect(merged.sources).toEqual([source('a')]);
  });

  it('来源读带回新偏好时覆盖同一主机，别的主机的偏好不丢', () => {
    const merged = mergeKnownSources(
      { sources: [], selected: null, transports: { a: 'ssh', b: 'https' } },
      { sources: [source('a')], selected: 'a', transports: { a: 'https' } },
    );

    expect(merged.transports).toEqual({ a: 'https', b: 'https' });
  });

  it('没有任何旧值时 transports 是空对象，来源照传', () => {
    const merged = mergeKnownSources(null, { sources: [source('a')], selected: 'a' });

    expect(merged).toEqual({ sources: [source('a')], selected: 'a', transports: {} });
  });
});
