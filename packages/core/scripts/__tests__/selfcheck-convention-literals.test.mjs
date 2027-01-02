import { describe, expect, it } from 'vitest';

import { literalHits } from '../selfcheck/checks/convention-literals.mjs';

describe('selfcheck 跨包约定字面量判据', () => {
  it('非 owner 的本地常量副本与 env 直读都命中', () => {
    const files = [
      {
        rel: 'packages/module-tools/src/checks/x.mjs',
        text: "const override = process.env.DSH_WB_CORE_CLIENT;\nconst root = env.DSH_WB_ROOT;\nconst pkg = '@jackwener/opencli';\nconst catalog = env.DSH_WB_OPENCLI_CATALOG;\n",
      },
      {
        rel: 'packages/module-tools/src/checks/y.mjs',
        text: "return readJson(join(dir, 'design.json'));\n",
      },
    ];
    expect(literalHits(files)).toEqual([
      'packages/module-tools/src/checks/x.mjs:1（DSH_WB_CORE_CLIENT）',
      'packages/module-tools/src/checks/x.mjs:2（DSH_WB_ROOT）',
      'packages/module-tools/src/checks/x.mjs:3（@jackwener/opencli）',
      'packages/module-tools/src/checks/x.mjs:4（DSH_WB_OPENCLI_CATALOG）',
      'packages/module-tools/src/checks/y.mjs:1（design.json）',
    ]);
  });

  it('owner 文件、导入 owner 常量与文案行不命中', () => {
    const files = [
      {
        rel: 'packages/shared/src/contract/conventions.ts',
        text: "export const CORE_CLIENT_ENV = 'DSH_WB_CORE_CLIENT';\n",
      },
      {
        rel: 'packages/module-tools/src/checks/x.mjs',
        text: "import { CORE_CLIENT_ENV } from '@dsh-workbench/shared/contract/conventions';\nconst override = process.env[CORE_CLIENT_ENV];\nline(`用 DSH_WB_CORE_CLIENT=<那版 client.js> 运行一次`);\nreturn readJson(join(dir, DESIGN_FILE));\n",
      },
      {
        rel: 'packages/module-tools/scripts/selfcheck/checks/fixture.mjs',
        text: "writeFileSync(join(probe, 'design.json'), JSON.stringify(design));\n",
      },
    ];
    expect(literalHits(files)).toEqual([]);
  });
});
