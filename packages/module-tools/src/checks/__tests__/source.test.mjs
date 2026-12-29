import { describe, expect, it } from 'vitest';
import * as source from '../source.mjs';
import { withModuleFixture } from './module-fixture.mjs';

describe('source 判据消费 AST import 事实', () => {
  it('import type 与字符串里的伪 import 不报，再导出与动态 import 计入', async () => {
    await withModuleFixture(
      {
        'src/client.tsx': [
          'import type { Button } from "@deepseek-ai/dsh-client-ui-primitives";',
          'export const decoy = "import x from \'@/app/entry\'";',
          'export const value = 1;',
        ].join('\n'),
        'src/host.ts': [
          'export { thing } from "@/app/entry";',
          'const mod = import("@deepseek-ai/dsh-client-ui-primitives");',
        ].join('\n'),
      },
      async ({ root }) => {
        const result = await source.run({ root });
        expect(result.status).toBe('fail');
        expect(result.problems).toHaveLength(2);
        expect(result.problems.some((one) => one.includes('@/app/entry'))).toBe(true);
        expect(result.problems.some((one) => one.includes('@deepseek-ai/dsh-client-ui-primitives'))).toBe(true);
      },
    );
  });

  it('共享包根入口只取类型、宿主入口只在宿主侧取运行值', async () => {
    await withModuleFixture(
      {
        'src/client.tsx': [
          'import type { SharedThing } from "@dsh-workbench/shared";',
          'export const value = 1;',
        ].join('\n'),
        'src/host.ts': [
          'import { sharedThing } from "@dsh-workbench/shared";',
          'import { hostThing } from "@dsh-workbench/shared/host";',
          'export const all = [sharedThing, hostThing];',
        ].join('\n'),
      },
      async ({ root }) => {
        const result = await source.run({ root });
        expect(result.status).toBe('fail');
        expect(result.problems).toHaveLength(1);
        expect(result.problems[0]).toContain('从 @dsh-workbench/shared 取了运行值');
      },
    );
  });

  it('import type 仍不能跨模块或进工作台入口层', async () => {
    await withModuleFixture(
      {
        'src/client.tsx': ['import type { A } from "@/app/typed";', 'export const value = 1;'].join('\n'),
        'src/host.ts': ['import type { B } from "@/modules/other/thing";', 'export const other = 1;'].join('\n'),
      },
      async ({ root }) => {
        const result = await source.run({ root });
        expect(result.status).toBe('fail');
        expect(result.problems).toHaveLength(2);
        expect(result.problems.some((one) => one.includes('@/app/typed'))).toBe(true);
        expect(result.problems.some((one) => one.includes('@/modules/other/thing'))).toBe(true);
      },
    );
  });
});
