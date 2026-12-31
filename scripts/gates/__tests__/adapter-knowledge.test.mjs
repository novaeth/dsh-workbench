import { describe, expect, it } from 'vitest';
import { inProbe } from '../rules/common.mjs';
import {
  ADAPTER_KNOWLEDGE_MARKS,
  adapterKnowledgeFindings,
  adapterKnowledgeGates,
  dataReaderFindings,
} from '../rules/adapter-knowledge.mjs';

describe('adapterKnowledgeFindings', () => {
  it('5 类 mark 都认得出，行号与文案对得上', () => {
    const found = inProbe(
      {
        'a.ts': "export const name = 'opencli';\nexport const pkg = '@jackwener/opencli';\nexport const manifest = 'cli-manifest.json';\nexport const win = '--window';\nexport const argv = [\n  'browser',\n  'x',\n];\n",
      },
      ({ tmp, at }) => adapterKnowledgeFindings([at('a.ts')], tmp),
    );
    expect(found.map((one) => one.line)).toEqual([1, 2, 2, 3, 4, 5]);
    expect(new Set(found.map((one) => one.text)).size).toBe(5);
    expect(ADAPTER_KNOWLEDGE_MARKS).toHaveLength(5);
  });

  it('同一行同一 mark 只报一条', () => {
    const found = inProbe(
      { 'a.ts': "export const a = 'opencli'; export const b = 'opencli';\n" },
      ({ tmp, at }) => adapterKnowledgeFindings([at('a.ts')], tmp),
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ file: 'a.ts', line: 1 });
  });

  it('干净文件为空，tab 旗标与非字面量浏览器不误报', () => {
    const found = inProbe(
      { 'a.ts': "export const ok = 1;\nexport const word = 'browser';\nexport const flag = '--tabx';\n" },
      ({ tmp, at }) => adapterKnowledgeFindings([at('a.ts')], tmp),
    );
    expect(found).toEqual([]);
  });
});

describe('dataReaderFindings', () => {
  it('有端口不报，没有端口报一条', () => {
    expect(dataReaderFindings(true)).toEqual([]);
    const found = dataReaderFindings(false);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ file: 'packages/shared/src/contract/readers/data.ts', line: 1 });
  });
});

describe('adapterKnowledgeGates', () => {
  it('WB-A2 / WB-A3 自测过', () => {
    expect(Object.keys(adapterKnowledgeGates)).toHaveLength(2);
    expect(adapterKnowledgeGates['WB-A2'].selfTest()).toBe(true);
    expect(adapterKnowledgeGates['WB-A3'].selfTest()).toBe(true);
  });
});
