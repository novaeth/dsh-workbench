import { describe, expect, it } from 'vitest';

import { consoleLogHits } from '../selfcheck/checks/log-prefix.mjs';

describe('selfcheck 宿主侧 console 日志前缀判据', () => {
  it('宿主侧裸 console 调用命中，包住 logLineOf 的合规', () => {
    const files = [
      {
        rel: 'packages/shared/src/host/supply/npm/plugin-dir.ts',
        text: 'console.warn(message, error);\n',
      },
      {
        rel: 'packages/core/src/modules/panels/model/market-transaction/market-landing.ts',
        text: "console.error(logLineOf('market landing read failed'), error);\n",
      },
      {
        rel: 'packages/core/src/shared/api/host/market/market-journal-store.ts',
        text: 'console.log();\n',
      },
    ];
    expect(consoleLogHits(files)).toEqual([
      'packages/shared/src/host/supply/npm/plugin-dir.ts:1',
      'packages/core/src/shared/api/host/market/market-journal-store.ts:1',
    ]);
  });

  it('非宿主侧文件与 web 日志适配器不在此判据内', () => {
    const files = [
      {
        rel: 'packages/core/src/app/layouts/env-gate/boot-gate.ts',
        text: 'warn: (message, error) => console.warn(message, error);\n',
      },
      {
        rel: 'packages/core/src/kernel/client/registry.ts',
        text: 'console.warn(logLineOf(`模块注册失败`));\n',
      },
    ];
    expect(consoleLogHits(files)).toEqual([]);
  });
});
