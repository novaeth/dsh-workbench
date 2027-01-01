import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { inProbe } from '../rules/common.mjs';
import {
  browserHostFindings,
  sharedAdapterFindings,
  sharedHostFindings,
  workbenchGraphGates,
} from '../rules/workbench-graph.mjs';

describe('sharedAdapterFindings', () => {
  const count = (input) => sharedAdapterFindings({ hasAdaptersDir: false, deps: [], imports: [], ...input }).length;

  it('六类发现', () => {
    expect(count({ hasAdaptersDir: true })).toBe(1);
    expect(count({ deps: ['@dsh-workbench/core'] })).toBe(1);
    expect(count({ deps: ['@dsh-workbench/adapter-runtime'] })).toBe(1);
    expect(count({ deps: ['react'] })).toBe(0);
    expect(count({ imports: [['packages/shared/src/a.ts', '@dsh-workbench/core']] })).toBe(1);
    expect(count({ imports: [['packages/shared/src/a.ts', '@dsh-workbench/adapter-supply']] })).toBe(1);
    expect(count({ imports: [['packages/shared/src/a.ts', 'execa']] })).toBe(1);
    expect(count({ imports: [['packages/shared/src/a.ts', 'opencli']] })).toBe(1);
    expect(count({ imports: [['packages/shared/src/a.ts', 'react']] })).toBe(0);
  });

  it('合法例外：执行 / 原子写 / 锁只认指定入口', () => {
    expect(count({ imports: [['packages/shared/src/host/seam/process.ts', 'execa']] })).toBe(0);
    expect(count({ imports: [['packages/shared/src/host/runtime/fs/fs-write.ts', 'write-file-atomic']] })).toBe(0);
    expect(count({ imports: [['packages/shared/src/host/runtime/dir-lock.ts', 'proper-lockfile']] })).toBe(0);
    expect(count({ imports: [['packages/shared/src/host/runtime/lease.ts', 'proper-lockfile']] })).toBe(1);
    expect(count({ imports: [['packages/shared/src/host/seam/process.ts', 'proper-lockfile']] })).toBe(1);
    expect(count({ imports: [['packages/shared/src/host/runtime/lease.ts', 'write-file-atomic']] })).toBe(1);
    expect(count({ imports: [['packages/shared/src/host/runtime/fs/fs-write.ts', 'execa']] })).toBe(1);
  });

  it('findings 带文案与修复建议', () => {
    const found = sharedAdapterFindings({ hasAdaptersDir: true, deps: [], imports: [] });
    expect(found[0]).toMatchObject({ file: 'packages/shared/src/adapters/', line: 1, text: 'shared 仍有适配器实现' });
    expect(found[0].fix.length).toBeGreaterThan(0);
  });
});

describe('browserHostFindings', () => {
  it('命中宿主前缀，放过浏览器文件', () => {
    const base = '/repo/packages/core/src';
    expect(browserHostFindings(new Set([join(base, 'kernel/host/a.ts')]), base)).toHaveLength(1);
    expect(browserHostFindings(new Set([join(base, 'app/layouts/a.ts')]), base)).toEqual([]);
    const found = browserHostFindings(new Set([join(base, 'app/units/host.ts')]), base);
    expect(found[0]).toMatchObject({ file: 'src/app/units/host.ts', line: 1 });
  });
});

describe('sharedHostFindings', () => {
  it('非类型 shared/host import 报出，type-only 与别的包不报', () => {
    const found = inProbe(
      {
        'a.ts': "import { x } from '@dsh-workbench/shared/host';\nexport const a = x;\n",
        'b.ts': "import type { X } from '@dsh-workbench/shared/host-internal/supply';\nexport type Y = X;\n",
        'c.ts': "import { y } from '@dsh-workbench/shared';\nexport const c = y;\n",
      },
      ({ tmp, at }) => sharedHostFindings(new Set([at('a.ts'), at('b.ts'), at('c.ts')]), tmp),
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ file: 'src/a.ts', line: 1 });
    expect(found[0].fix).toContain('kit');
  });

  it('value import 的 host-internal 也报', () => {
    const found = inProbe(
      { 'd.ts': "import { y } from '@dsh-workbench/shared/host-internal/supply';\nexport const d = y;\n" },
      ({ tmp, at }) => sharedHostFindings(new Set([at('d.ts')]), tmp),
    );
    expect(found).toHaveLength(1);
  });
});

describe('workbenchGraphGates', () => {
  it('15 条 gate 都带 run 与 selfTest', () => {
    expect(Object.keys(workbenchGraphGates)).toHaveLength(15);
    for (const one of Object.values(workbenchGraphGates)) {
      expect(typeof one.run).toBe('function');
      expect(typeof one.selfTest).toBe('function');
    }
  });

  it('可调的自测过', () => {
    expect(workbenchGraphGates['SH-A1'].selfTest()).toBe(true);
    expect(workbenchGraphGates['WB-K2'].selfTest()).toBe(true);
    expect(workbenchGraphGates['WB-A1'].selfTest()).toBe(true);
    expect(workbenchGraphGates['WB-R1'].selfTest()).toBe(true);
    expect(workbenchGraphGates['WB-R2'].selfTest()).toBe(true);
    expect(workbenchGraphGates['SH-R1'].selfTest()).toBe(true);
    expect(workbenchGraphGates['WB-C1'].selfTest()).toBe(true);
  });
});
