import { describe, expect, it } from 'vitest';
import * as primitives from '../primitives.mjs';
import { withModuleFixture } from './module-fixture.mjs';

describe('primitives 判据消费 AST import 事实', () => {
  it('只取类型的种子 import 与字符串里的 import 不算使用平台种子词', async () => {
    await withModuleFixture(
      {
        'src/client.tsx': [
          'import type { Button } from "@deepseek-ai/dsh-client-ui-primitives";',
          'export const decoy = "import { Card } from \'@deepseek-ai/dsh-client-ui-primitives\'";',
          'export const ok = 1;',
        ].join('\n'),
      },
      async ({ root }) => {
        const result = await primitives.run({ root });
        expect(result.status).toBe('skip');
        expect(result.problems).toEqual([]);
      },
    );
  });
});
