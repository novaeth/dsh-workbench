import { describe, expect, it } from 'vitest';

import { moduleDeclarationProblemsOf } from '../module-manifest.mjs';
import {
  componentImportFindingsOf,
  misplacedTests,
  modelImportFindingsOf,
  protocolDeclarationsOf,
} from '../module-rules.mjs';

describe('module rules', () => {
  it('flags banned model imports, skips type-only imports, and follows module-tools patterns', () => {
    const facts = [
      { spec: 'react', line: 1, typeOnly: false },
      { spec: 'react', line: 2, typeOnly: true },
      { spec: 'OpenCLI', line: 3, typeOnly: false },
      { spec: 'opencli', line: 4, typeOnly: false },
      { spec: '@/components/x', line: 5, typeOnly: false },
      { spec: '../host', line: 6, typeOnly: false },
    ];
    const findings = modelImportFindingsOf('src/model/a.ts', facts);
    expect(findings.map((one) => one.spec)).toEqual(['react', 'opencli', '@/components/x', '../host']);
    expect(findings[0].rule).toBe('S81');
    expect(modelImportFindingsOf('src/components/a.tsx', facts)).toEqual([]);
  });

  it('flags banned component imports and skips type-only imports', () => {
    const facts = [
      { spec: 'node:fs', line: 1, typeOnly: false },
      { spec: 'node:fs', line: 2, typeOnly: true },
      { spec: '@dsh-workbench/shared/host', line: 3, typeOnly: false },
      { spec: 'OpenCLI', line: 4, typeOnly: false },
      { spec: 'opencli', line: 5, typeOnly: false },
      { spec: '@/host', line: 6, typeOnly: false },
    ];
    const findings = componentImportFindingsOf('src/components/a.tsx', facts);
    expect(findings.map((one) => one.spec)).toEqual([
      'node:fs',
      '@dsh-workbench/shared/host',
      'opencli',
      '@/host',
    ]);
    expect(findings[0].rule).toBe('S82');
    expect(componentImportFindingsOf('src/model/a.ts', facts)).toEqual([]);
  });

  it('reports local protocol redeclarations with line numbers', () => {
    const text = ['const x = 1;', 'interface UnitModuleFace {}', 'type BoardProps = {};'].join('\n');
    expect(protocolDeclarationsOf(text)).toEqual([
      { name: 'UnitModuleFace', line: 2 },
      { name: 'BoardProps', line: 3 },
    ]);
  });

  it('keeps tests in __tests__ folders', () => {
    expect(misplacedTests(['src/a/b.test.ts', 'src/a/__tests__/b.test.ts', 'src/a/b.ts'])).toEqual([
      'src/a/b.test.ts',
    ]);
  });
});

describe('moduleDeclarationProblemsOf', () => {
  it('delegates to the shared declaration field set', () => {
    const valid = {
      apiVersion: 3,
      unit: 'demo',
      title: { zh: '演示', en: 'Demo' },
      card: null,
      tools: [],
      host: { inject: [] },
    };
    expect(moduleDeclarationProblemsOf('@t/demo', valid)).toEqual([]);
    expect(moduleDeclarationProblemsOf('@t/demo', { unit: 'demo' }).join('\n')).toContain('apiVersion');
    expect(
      moduleDeclarationProblemsOf('@t/demo', { ...valid, title: { zh: '演示', en: '' } }).join('\n'),
    ).toContain('title.en');
  });
});
