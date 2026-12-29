import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

describe('设置折叠区：收起是右箭头，展开才转向下', () => {
  it('★ 展开时箭头旋转 90 度', () => {
    const css = read('workbench-settings/rows/SettingsDisclosure.module.css');

    expect(css).toContain("[aria-expanded='true'] .chevron");
    expect(css).toContain('transform: rotate(90deg);');
    expect(css).not.toContain('transform: rotate(180deg);');
  });
});
