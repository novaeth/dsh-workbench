import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (name: string): string => readFileSync(new URL(name, import.meta.url), 'utf8');

function between(text: string, start: string, end: string): string {
  const from = text.indexOf(start);
  const to = text.indexOf(end, from + start.length);
  return from === -1 || to === -1 ? '' : text.slice(from, to);
}

describe('发现页来源切换触发市场结论重算', () => {
  it('★ 选择、删除当前选中、添加新选中来源后都触发重算', () => {
    const source = read('../discover/use-discover.ts');
    expect(source).toContain("from '../market/use-module-versions'");
    expect(source).toContain('refreshMarketSource');
    expect(between(source, 'const addSource =', 'const removeSourceById =')).toContain('refreshMarketSource');
    expect(between(source, 'const removeSourceById =', 'const selectSource =')).toContain('refreshMarketSource');
    expect(between(source, 'const selectSource =', 'const install =')).toContain('refreshMarketSource');
  });
});
