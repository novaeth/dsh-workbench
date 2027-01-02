import { describe, expect, it } from 'vitest';
import { guardHits } from '../selfcheck/checks/value-guards.mjs';

describe('selfcheck 值守卫形状判据', () => {
  it('内联 typeof-object 判定与本地 text 副本都命中', () => {
    const files = [
      { rel: 'packages/core/src/a.ts', text: "export const ok = (v: unknown): boolean => typeof v === 'object' && v !== null;\n" },
      { rel: 'packages/core/src/b.ts', text: "export const ok = (v: unknown): boolean => v !== null && typeof v === 'object';\n" },
      { rel: 'packages/core/src/c.ts', text: "function text(v: unknown): string {\n  return typeof v === 'string' ? v.trim() : '';\n}\nexport { text };\n" },
    ];
    expect([...new Set(guardHits(files).map((one) => one.split(' ')[0]))]).toEqual([
      'packages/core/src/a.ts:1',
      'packages/core/src/b.ts:1',
      'packages/core/src/c.ts:1',
    ]);
  });

  it('走 guards 与领域谓词不命中', () => {
    const files = [
      { rel: 'packages/core/src/a.ts', text: "import { isRecord } from '@dsh-workbench/shared/host-internal/guards';\nexport const ok = (v: unknown): boolean => isRecord(v);\n" },
      { rel: 'packages/core/src/b.ts', text: "function isBrowserId(v: unknown): v is string {\n  return typeof v === 'string' && ['a'].includes(v);\n}\nexport { isBrowserId };\n" },
      { rel: 'packages/core/src/c.ts', text: "function numberOf(v: unknown): number {\n  return typeof v === 'number' ? v : 0;\n}\nexport { numberOf };\n" },
    ];
    expect(guardHits(files)).toEqual([]);
  });
});
