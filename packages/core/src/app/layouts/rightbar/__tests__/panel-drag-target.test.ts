import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const HERE = new URL('../', import.meta.url);
const CSS = readFileSync(new URL('shell/ModulesPage.module.css', HERE), 'utf8');

describe('拖动排序的光标归样式管', () => {
  it('★ 光标归我们管（原生拖放那套控不了光标）：拖动中给 grabbing / not-allowed', () => {
    expect(CSS).toMatch(/\.gripBlocked \{[^}]*cursor: not-allowed/);
    expect(CSS).toMatch(/\.rowBlocked \{[^}]*cursor: not-allowed/);
    expect(CSS).toMatch(/\.grip \{[^}]*cursor: grab/);
    expect(CSS).not.toMatch(/\.row \{[^}]*cursor: grab/);
  });
});
