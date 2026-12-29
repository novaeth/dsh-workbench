import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { declaredToolsProblemOf, renderDeclaredTools } from '../declared-tools.mjs';
import { datasourceProblemOf } from '../datasource-file.mjs';
import { generatedFileOf, stringLiteralOf, stripGenerated } from '../generated-file.mjs';
import { sitesProblemOf } from '../sites-file.mjs';
import { sync } from '../sync.mjs';

function tempRoot() {
  const root = mkdtempSync(join(tmpdir(), 'wb-generated-file-'));
  mkdirSync(join(root, 'src'), { recursive: true });
  return root;
}

const VALID_WORKBENCH = {
  apiVersion: 3,
  unit: 'demo',
  title: { zh: '演示', en: 'Demo' },
  card: null,
  tools: [{ name: 'demo_run', writes: false, key: 'run' }],
  host: { inject: [] },
};

function writeManifest(root, workbench = VALID_WORKBENCH) {
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ name: '@t/module-demo', dsh: { workbench } }, null, 2),
  );
}

describe('generatedFileOf', () => {
  it('covers unused, missing, stale and matching states with custom wording', () => {
    const file = generatedFileOf({
      path: 'src/out.ts',
      header: 'export const OUT = {',
      headerText: 'export const OUT',
      applies: (input) => input.on,
      render: () => 'export const OUT = { a: 1 };\n',
      unused: () => 'unused',
      missing: () => 'missing',
      stale: () => 'stale',
    });
    const root = tempRoot();
    try {
      expect(file.problemOf(root, { on: false })).toBeUndefined();
      expect(file.problemOf(root, { on: true })).toBe('missing');
      writeFileSync(join(root, 'src/out.ts'), 'hand written\n');
      expect(file.problemOf(root, { on: false })).toBe('unused');
      expect(file.problemOf(root, { on: true })).toBe('stale');
      writeFileSync(join(root, 'src/out.ts'), 'export const OUT = {\n  a: 1\n};\n');
      expect(file.problemOf(root, { on: true })).toBeUndefined();
      writeFileSync(join(root, 'src/out.ts'), 'const hand = 1;\n');
      expect(() => file.assertGeneratedOf(root)).toThrow('不是生成物');
      writeFileSync(join(root, 'src/out.ts'), 'export const OUT = { a: 1 };\n');
      expect(() => file.assertGeneratedOf(root)).not.toThrow();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('normalizes whitespace and quotes and shares string escaping', () => {
    expect(stripGenerated('export const X = {\n  "a": 1\n};')).toBe("exportconstX={'a':1};");
    expect(stringLiteralOf("a'b\\c\nd\te")).toBe("'a\\'b\\\\c\\nd\\te'");
  });
});

describe('generated descriptors', () => {
  it('keeps existing three-state wording for each generated file', () => {
    const root = tempRoot();
    try {
      expect(sitesProblemOf(root, {})).toBeUndefined();
      expect(sitesProblemOf(root, { oa: { origin: 'https://oa.example.com' } })).toContain('不存在');
      writeFileSync(join(root, 'src/sites.ts'), 'export const SITES = {};\n');
      expect(sitesProblemOf(root, {})).toContain('没有站点');
      expect(sitesProblemOf(root, { oa: { origin: 'https://oa.example.com' } })).toContain('sync');
      expect(declaredToolsProblemOf(root, { tools: [{ name: 'demo_run', writes: false, key: 'run' }] })).toContain(
        '不存在',
      );
      expect(
        declaredToolsProblemOf(root, {
          tools: [
            { name: 'demo_run', writes: false, key: 'run' },
            { name: 'demo_list', writes: false },
          ],
        }),
      ).toContain('没有 key');
      expect(datasourceProblemOf(root, undefined, undefined)).toBeUndefined();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('escapes declared-tool names with the same literal rule as datasource', () => {
    expect(renderDeclaredTools({ tools: [{ name: "tool'name", writes: true, key: 'run' }] })).toContain(
      "name: 'tool\\'name'",
    );
    expect(stringLiteralOf("tool'name")).toBe("'tool\\'name'");
  });

  it('refuses to overwrite handwritten datasource / declared-tools during sync', async () => {
    const declared = tempRoot();
    const datasource = tempRoot();
    try {
      writeManifest(declared);
      writeFileSync(join(declared, 'src/declared-tools.ts'), 'const hand = 1;\n');
      await expect(sync({ root: declared })).rejects.toThrow('不是生成物');

      writeManifest(datasource, { ...VALID_WORKBENCH, tools: [] });
      writeFileSync(
        join(datasource, 'design.json'),
        JSON.stringify({
          datasource: {
            key: 'list',
            recipe: { origin: 'https://x.example.com', request: { method: 'GET', path: '/api/x' } },
          },
        }),
      );
      writeFileSync(join(datasource, 'src/datasource.ts'), 'const hand = 1;\n');
      await expect(sync({ root: datasource })).rejects.toThrow('不是生成物');
    } finally {
      rmSync(declared, { recursive: true, force: true });
      rmSync(datasource, { recursive: true, force: true });
    }
  });
});
