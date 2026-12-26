import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const toolbar = readFileSync(new URL('../discover/discover-toolbar.tsx', import.meta.url), 'utf8');

describe('发现页工具栏的来源标签', () => {
  it('★ 切换来源、payload 清空期间仍按已知来源与选中项显示当前来源名', () => {
    expect(toolbar).toContain('marketSourceOf({ sources: d.sources, selected: d.selected })');
    expect(toolbar).not.toContain('d.payload === null ? undefined : marketSourceOf(d.payload)');
  });
});
