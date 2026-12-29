import { describe, expect, it } from 'vitest';
import type { MarketIndexEntry } from '@dsh-workbench/shared/contract/protocol/market-index';
import { workbenchEntryOf } from '../market-transaction/workbench-entry';

function entryOf(metadata: MarketIndexEntry['metadata']): MarketIndexEntry {
  return { name: '@a/x', ...(metadata === undefined ? {} : { metadata }), versions: [] };
}

describe('workbench-entry：索引条目是不是工作台模块', () => {
  it('metadata.workbench = true 就算，labels 可有可无', () => {
    expect(workbenchEntryOf(entryOf({ workbench: true }))).toBe(true);
    expect(workbenchEntryOf(entryOf({ workbench: true, labels: ['other'] }))).toBe(true);
  });

  it('labels 里有 workbench 标签就算，不要求 category', () => {
    expect(workbenchEntryOf(entryOf({ labels: ['workbench'] }))).toBe(true);
    expect(workbenchEntryOf(entryOf({ labels: ['other', 'workbench'] }))).toBe(true);
  });

  it('只靠 category 且 labels 为空也算', () => {
    expect(workbenchEntryOf(entryOf({ category: 'workbench' }))).toBe(true);
    expect(workbenchEntryOf(entryOf({ category: 'workbench', labels: [] }))).toBe(true);
  });

  it('category 是 workbench 但 labels 有别的标签就不算', () => {
    expect(workbenchEntryOf(entryOf({ category: 'workbench', labels: ['other'] }))).toBe(false);
  });

  it('三路信号都没有就不算', () => {
    expect(workbenchEntryOf(entryOf(undefined))).toBe(false);
    expect(workbenchEntryOf(entryOf({ workbench: false }))).toBe(false);
    expect(workbenchEntryOf(entryOf({ category: 'tools' }))).toBe(false);
    expect(workbenchEntryOf(entryOf({ category: 'tools', labels: ['workbench'] }))).toBe(true);
  });
});
