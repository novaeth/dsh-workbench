import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (name: string): string => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

const INDEX = read('index.ts');
const REGISTRY = read('registry-declaration.ts');
const SOURCE = read('plugin-source.ts');

describe('adapter-supply 入口只拥有 supply 自有能力', () => {
  it('不再转发 shared/host 与 adapter-runtime 的原语', () => {
    expect(INDEX).not.toMatch(/export\s+(?:type\s+)?\{[^}]*\}\s*from '@dsh-workbench\/shared\/host'/);
    expect(INDEX).not.toContain("export { OPENCLI_MANIFEST_FILE } from '@dsh-workbench/adapter-runtime'");
    expect(REGISTRY).not.toMatch(/export\s+(?:type\s+)?\{[^}]*\}\s*from '@dsh-workbench\/shared\/host'/);
    expect(SOURCE).not.toMatch(/export\s+(?:type\s+)?\{[^}]*\}\s*from '@dsh-workbench\/shared\/host'/);
  });
});
