import { describe, expect, it } from 'vitest';
import * as alias from '../alias.mjs';
import { withModuleFixture } from './module-fixture.mjs';

describe('alias 判据消费 AST import 事实', () => {
  it('注释、字符串里的伪 @/ 不报，import type 与运行值都带行号报出', async () => {
    await withModuleFixture(
      {
        'src/client.tsx': [
          '// import { a } from "@/app/comment";',
          'import type { A } from "@/app/typed";',
          'export const decoy = "from \'@/app/string\'";',
          'export const value = 1;',
        ].join('\n'),
        'src/other.ts': [
          'import { entry } from "@/app/entry";',
          'export const used = entry;',
        ].join('\n'),
      },
      async ({ root }) => {
        const result = await alias.run({ root });
        expect(result.status).toBe('fail');
        expect(result.problems).toHaveLength(2);
        const problems = result.problems.map((one) => one.replaceAll('\\', '/'));
        expect(problems.some((one) => one.includes('src/client.tsx:2 用了 @/app/typed'))).toBe(true);
        expect(problems.some((one) => one.includes('src/other.ts:1 用了 @/app/entry'))).toBe(true);
      },
    );
  });
});
