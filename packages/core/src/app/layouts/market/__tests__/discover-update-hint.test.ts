import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

const CSS = read('market-shared.module.css');

describe('发现列表那一格：有新版本时用黄字说「有新版本」', () => {
  it('★ 黄字取 warn 令牌，不写字面色值', () => {
    expect(CSS).toContain('.discoverUpdateAction {');
    expect(CSS).toContain('color: var(--dsw-alias-state-warn-primary);');
  });
});
