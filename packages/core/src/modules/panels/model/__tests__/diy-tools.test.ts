import { describe, expect, it } from 'vitest';
import { WORKBENCH_ADAPTERS } from '@dsh-workbench/shared/host-internal/adapters';
import { fakeAdapterSet } from '@dsh-workbench/shared/testing';
import { diyToolDescriptors, diyToolRuntimeOf } from '../diy/diy-tools';

const set = fakeAdapterSet();
const ctx = {
  get: (key: string) => (key === WORKBENCH_ADAPTERS ? set : undefined),
} as never;

describe('DIY 工具定义与运行时装配', () => {
  it('五个 DIY 工具各有名字、参数都是封闭对象', () => {
    const names = diyToolDescriptors.map((one) => one.name);
    expect(names).toEqual([
      'workbench_diy_status',
      'workbench_diy_panel',
      'workbench_diy_recon',
      'workbench_diy_show',
      'workbench_diy_install',
    ]);
    for (const one of diyToolDescriptors) {
      expect(one.parameters).toMatchObject({ type: 'object', additionalProperties: false });
    }
  });

  it('运行时装配沿用适配器的模块端口，安装运行表按需带上', () => {
    const deps = {
      market: {},
      panels: {},
      previewOf: () => null,
      gates: {},
    } as never;
    const runtime = diyToolRuntimeOf(ctx, deps);
    expect(runtime.supply).toBe(set.supply.modules);
    expect(runtime.installRuns).toBeUndefined();
    const runs = {} as never;
    expect(diyToolRuntimeOf(ctx, { ...(deps as object), installRuns: runs } as never).installRuns).toBe(runs);
  });
});
