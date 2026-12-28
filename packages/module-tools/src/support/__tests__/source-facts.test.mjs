import { describe, expect, it } from 'vitest';

import { mountedFactsOf, sourceFactsOf } from '../source-facts.mjs';

describe('sourceFactsOf', () => {
  it('collects only StringLiteral nodes and ignores comments, regex and templates', () => {
    const source = [
      "// 'commented-tool'",
      "/* 'block-tool' */",
      "const single = 'tool-single';",
      'const double = "tool-double";',
      'const template = `tool-template`;',
      "const embedded = /'regex-tool'/;",
      'const text = `contains \'quoted-tool\'`;',
    ].join('\n');
    const facts = sourceFactsOf(source, 'sample.ts');
    expect(facts.stringLiterals).toContain('tool-single');
    expect(facts.stringLiterals).toContain('tool-double');
    expect(facts.stringLiterals).not.toContain('commented-tool');
    expect(facts.stringLiterals).not.toContain('block-tool');
    expect(facts.stringLiterals).not.toContain('tool-template');
    expect(facts.stringLiterals).not.toContain('regex-tool');
    expect(facts.stringLiterals).not.toContain('quoted-tool');
  });

  it('reports static, side-effect, export, type-only and dynamic imports with bindings', () => {
    const source = [
      "import Default, { type A, B as C } from 'pkg';",
      "import type { D } from 'types';",
      "import '@scope/side';",
      "export { type E, F } from 'reexport';",
      "export type { G } from 'typed-export';",
      "export * from 'star';",
      "const dynamic = import('dyn');",
    ].join('\n');
    const facts = sourceFactsOf(source, 'imports.ts');
    expect(facts.imports).toEqual([
      {
        specifier: 'pkg',
        form: 'import',
        typeOnly: false,
        names: [
          { name: 'Default', type: false },
          { name: 'A', type: true },
          { name: 'C', type: false },
        ],
      },
      { specifier: 'types', form: 'import', typeOnly: true, names: [{ name: 'D', type: true }] },
      { specifier: '@scope/side', form: 'side-effect', typeOnly: false, names: [] },
      {
        specifier: 'reexport',
        form: 'export',
        typeOnly: false,
        names: [
          { name: 'E', type: true },
          { name: 'F', type: false },
        ],
      },
      { specifier: 'typed-export', form: 'export', typeOnly: true, names: [{ name: 'G', type: true }] },
      { specifier: 'star', form: 'export', typeOnly: false, names: [] },
      { specifier: 'dyn', form: 'dynamic', typeOnly: false, names: [] },
    ]);
  });

  it('collects static SITES references and destructured names', () => {
    const source = [
      'SITES.oa;',
      "SITES['oa-prod'];",
      "SITES?.['staging'];",
      "const { api, 'api-prod': prod } = SITES;",
    ].join('\n');
    const facts = sourceFactsOf(source, 'sites.ts');
    expect(facts.sites.names).toEqual(['oa', 'oa-prod', 'staging', 'api', 'api-prod']);
    expect(facts.sites.dynamic).toBe(false);
  });

  it('flags dynamic SITES usage without treating string arguments as dynamic', () => {
    const dynamicSources = [
      'const { ...rest } = SITES;',
      'const { [key]: value } = SITES;',
      'const picked = SITES[key];',
      'const spread = { ...SITES };',
      'const listed = Object.values(SITES);',
      'const entries = Object.entries(SITES);',
      'const keys = Object.keys(SITES);',
      'const cast = SITES as unknown;',
      'const copy = SITES;',
      'const template = SITES[`oa`];',
    ];
    for (const source of dynamicSources) {
      expect(sourceFactsOf(source, 'dynamic.ts').sites.dynamic).toBe(true);
    }
    expect(sourceFactsOf("SITES['oa'];", 'static.ts').sites.dynamic).toBe(false);
    expect(sourceFactsOf('SITES?.oa;', 'optional.ts').sites).toMatchObject({ names: [], dynamic: false });
  });

  it('collects site literals only from files shaped like recipes', () => {
    const recipe = sourceFactsOf(
      "const recipe = { site: 'oa', request: { method: 'GET' } };",
      'recipe.ts',
    );
    expect(recipe.sites.recipeSites).toEqual(['oa']);
    const withSteps = sourceFactsOf(
      "const recipe = { site: 'oa-prod', steps: [] };",
      'steps.ts',
    );
    expect(withSteps.sites.recipeSites).toEqual(['oa-prod']);
    const plain = sourceFactsOf("const site = { site: 'ghost' };", 'plain.ts');
    expect(plain.sites.recipeSites).toEqual([]);
  });

  it('ignores comments and strings for sites, site literals and literal origins', () => {
    const source = [
      "// SITES.ghost site: 'ghost' origin: 'https://ghost.example'",
      "const decoy = \"SITES.ghost site: 'ghost' origin: 'https://ghost.example'\";",
      "const recipe = { site: 'oa', request: { method: 'GET' } };",
    ].join('\n');
    const facts = sourceFactsOf(source, 'decoy.ts');
    expect(facts.sites.names).toEqual([]);
    expect(facts.sites.recipeSites).toEqual(['oa']);
    expect(facts.sites.hasLiteralOrigin).toBe(false);
  });

  it('marks literal origins and ignores non-http origins', () => {
    expect(sourceFactsOf("const site = { origin: 'https://oa.example.com' };", 'x.ts').sites.hasLiteralOrigin).toBe(true);
    expect(sourceFactsOf("const site = { origin: 'http://oa.example.com' };", 'x.ts').sites.hasLiteralOrigin).toBe(true);
    expect(sourceFactsOf("const site = { origin: 'ftp://oa.example.com' };", 'x.ts').sites.hasLiteralOrigin).toBe(false);
  });
});

describe('mountedFactsOf', () => {
  it('reads prefs only from the mounted result field', () => {
    expect(mountedFactsOf(undefined).prefs).toBe(false);
    expect(mountedFactsOf({}).prefs).toBe(false);
    expect(mountedFactsOf({ prefs: undefined }).prefs).toBe(false);
    expect(mountedFactsOf({ prefs: { resource: 'x', handle: () => ({}) } }).prefs).toBe(true);
  });
});
