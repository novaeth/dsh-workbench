import { describe, expect, it } from 'vitest';
import { inProbe } from '../rules/common.mjs';
import {
  contractEntryFindings,
  moduleGates,
  moduleImportSelfTestOf,
  moduleManifestFindings,
  moduleRuleRelOf,
} from '../rules/module-gates.mjs';
import { modelImportFindingsOf } from '../../../packages/module-tools/src/support/module-rules.mjs';

describe('contractEntryFindings', () => {
  it('缺入口与缺 exports 各报一条', () => {
    const found = contractEntryFindings(false, { exports: {} }, []);
    expect(found).toHaveLength(2);
    expect(found[0]).toMatchObject({ file: 'packages/core/src/kernel/contract/index.ts', line: 1 });
    expect(found[1]).toMatchObject({ file: 'packages/core/package.json', line: 1 });
  });

  it('面没从 core/contract 取协议时报出', () => {
    const found = inProbe(
      {
        'a/src/host.ts': 'export const a = 1;\n',
        'b/src/host.ts': "import type { X } from '@dsh-workbench/core/contract';\nexport type Y = X;\n",
      },
      ({ at }) => contractEntryFindings(true, { exports: { './contract': './x' } }, [at('a/src/host.ts'), at('b/src/host.ts')]),
    );
    expect(found).toHaveLength(1);
    expect(found[0].file.endsWith('a/src/host.ts')).toBe(true);
    expect(found[0].text).toBe('面没有从 core/contract 取类型');
  });

  it('入口与 exports 齐、面都取协议时为空', () => {
    const found = inProbe(
      { 'b/src/host.ts': "import type { X } from '@dsh-workbench/core/contract';\nexport type Y = X;\n" },
      ({ at }) => contractEntryFindings(true, { exports: { './contract': './x' } }, [at('b/src/host.ts')]),
    );
    expect(found).toEqual([]);
  });
});

describe('moduleManifestFindings', () => {
  const good = {
    apiVersion: 3,
    unit: 'x',
    title: { zh: '名字', en: 'Name' },
    card: null,
    tools: [],
    host: { inject: [] },
  };

  it('缺 unit 报一条', () => {
    const found = inProbe(
      { 'pkg/host.js': '', 'pkg/client.js': '' },
      ({ at }) =>
        moduleManifestFindings(
          { name: 'm', dsh: { workbench: { ...good, unit: '' }, workbenchFaces: { host: 'host.js', client: 'client.js' } } },
          at('pkg'),
        ),
    );
    expect(found).toHaveLength(1);
    expect(found[0].text).toBe('dsh.workbench.unit 缺失');
  });

  it('缺面报两条', () => {
    const found = inProbe(
      { 'pkg/host.js': '', 'pkg/client.js': '' },
      ({ at }) => moduleManifestFindings({ name: 'm', dsh: { workbench: good, workbenchFaces: {} } }, at('pkg')),
    );
    expect(found.map((one) => one.text)).toEqual(['workbenchFaces.host 不存在', 'workbenchFaces.client 不存在']);
  });

  it('非法 title 报出 title.en', () => {
    const found = inProbe(
      { 'pkg/host.js': '', 'pkg/client.js': '' },
      ({ at }) =>
        moduleManifestFindings(
          {
            name: 'm',
            dsh: {
              workbench: { ...good, title: { zh: '名字', en: '' } },
              workbenchFaces: { host: 'host.js', client: 'client.js' },
            },
          },
          at('pkg'),
        ),
    );
    expect(found.some((one) => one.text.includes('title.en'))).toBe(true);
  });

  it('合法清单为空', () => {
    const found = inProbe(
      { 'pkg/host.js': '', 'pkg/client.js': '' },
      ({ at }) =>
        moduleManifestFindings(
          { name: 'm', dsh: { workbench: good, workbenchFaces: { host: 'host.js', client: 'client.js' } } },
          at('pkg'),
        ),
    );
    expect(found).toEqual([]);
  });
});

describe('moduleRuleRelOf 与 selfTest helper', () => {
  it('取第一个 /src/ 之后的部分', () => {
    expect(moduleRuleRelOf('packages/m/src/model/a.ts')).toBe('src/model/a.ts');
    expect(moduleRuleRelOf('no-prefix')).toBe('no-prefix');
    expect(moduleRuleRelOf('packages/m/src/components/a.tsx')).toBe('src/components/a.tsx');
  });

  it('moduleImportSelfTestOf 认相对路径与发现', () => {
    expect(moduleImportSelfTestOf('packages/m/src/model/a.ts', modelImportFindingsOf, "import { x } from 'react';\n", 'src/model/a.ts')).toBe(true);
    expect(moduleImportSelfTestOf('packages/m/src/model/a.ts', modelImportFindingsOf, "import { x } from 'react';\n", 'src/model/b.ts')).toBe(false);
  });
});

describe('moduleGates', () => {
  it('10 条 gate 都带 run 与 selfTest', () => {
    expect(Object.keys(moduleGates)).toHaveLength(10);
    for (const one of Object.values(moduleGates)) {
      expect(typeof one.run).toBe('function');
      expect(typeof one.selfTest).toBe('function');
    }
  });

  it('MOD-M2 与 MOD-C1 自测过', () => {
    expect(moduleGates['MOD-M2'].selfTest()).toBe(true);
    expect(moduleGates['MOD-C1'].selfTest()).toBe(true);
    expect(moduleGates['MOD-L1'].selfTest()).toBe(true);
    expect(moduleGates['MOD-C2'].selfTest()).toBe(true);
  });
});
