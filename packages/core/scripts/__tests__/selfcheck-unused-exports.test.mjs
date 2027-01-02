import { describe, expect, it } from 'vitest';
import { unusedExportsOf } from '../selfcheck/checks/unused-exports.mjs';

describe('selfcheck 无引用导出判据', () => {
  it('只拦公开入口外、没有非测试消费者的 src 导出', () => {
    const files = [
      { rel: 'packages/core/src/a.ts', text: 'export function used() {}\nexport function testOnly() {}\nexport function dead() {}\n' },
      { rel: 'packages/core/src/b.ts', text: "import { used } from './a';\nused();\n" },
      { rel: 'packages/shared/src/contract/x.ts', text: 'export type Public = string;\n' },
      { rel: 'packages/core/src/__tests__/x.test.ts', text: "import { testOnly } from '../a';\ntestOnly();\nexport const testHelper = 1;\n" },
    ];
    expect(unusedExportsOf(files)).toEqual(['packages/core/src/a.ts:2 testOnly', 'packages/core/src/a.ts:3 dead']);
  });
});
