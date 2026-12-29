import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { importsOf, resolveImportSpecifier, resolveLocal } from '../import-facts.mjs';

describe('importsOf', () => {
  it('reads the AST: comments and strings do not produce imports; mixed and type-only clauses are classified', () => {
    const source = [
      "// import fake from 'commented';",
      "const decoy = \"require('stringy')\";",
      "import Default, { type A, B } from 'pkg';",
      "import type { C } from 'types';",
      "import { type D } from 'type-mixed';",
      "import '@scope/side';",
      "export { type E, F } from 'reexport';",
      "export type { G } from 'typed-export';",
      "const dynamic = import('dyn');",
      "const cjs = require('commonjs');",
      "import eq = require('equals');",
    ].join('\n');
    const facts = importsOf(source, { fileName: 'imports.ts' });
    expect(facts.map((one) => [one.specifier, one.form, one.typeOnly, one.line])).toEqual([
      ['pkg', 'import', false, 3],
      ['types', 'import', true, 4],
      ['type-mixed', 'import', true, 5],
      ['@scope/side', 'side-effect', false, 6],
      ['reexport', 'export', false, 7],
      ['typed-export', 'export', true, 8],
      ['dyn', 'dynamic', false, 9],
      ['commonjs', 'require', false, 10],
      ['equals', 'import-equals', false, 11],
    ]);
    expect(facts[0].names).toEqual([
      { name: 'Default', type: false },
      { name: 'A', type: true },
      { name: 'B', type: false },
    ]);
  });

  it('limits forms with options', () => {
    const source = "import a from './a';\nconst b = require('./b');\n";
    expect(importsOf(source, { forms: ['import'] }).map((one) => one.specifier)).toEqual(['./a']);
  });

  it('uses the AST node start for line numbers', () => {
    const source = "\n\nimport { x } from 'pkg';\n";
    expect(importsOf(source, { fileName: 'lines.ts' })[0].line).toBe(3);
  });
});

describe('local resolution', () => {
  it('resolves relative specifiers and own module aliases with extension probing', () => {
    const root = mkdtempSync(join(tmpdir(), 'wb-import-facts-'));
    try {
      const src = join(root, 'src');
      mkdirSync(join(src, 'model'), { recursive: true });
      writeFileSync(join(src, 'host.ts'), 'export const host = 1;\n');
      writeFileSync(join(src, 'model', 'x.ts'), 'export const x = 1;\n');
      expect(resolveImportSpecifier('./model/x.js', join(src, 'host.ts'))).toBe(join(src, 'model', 'x.ts'));
      expect(resolveLocal(root, 'demo', join(src, 'host.ts'), '@/modules/demo/model/x')).toBe(
        join(src, 'model', 'x.ts'),
      );
      expect(resolveLocal(root, 'demo', join(src, 'host.ts'), '@/modules/other/model/x')).toBeUndefined();
      expect(resolveImportSpecifier('pkg', join(src, 'host.ts'))).toBeUndefined();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
