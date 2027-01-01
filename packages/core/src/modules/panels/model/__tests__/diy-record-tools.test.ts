import { describe, expect, it } from 'vitest';
import { recordToolDescriptors, recordToolRuntimeOf } from '../diy-record/diy-record-tools';
import {
  DIY_RECORD_DETAIL_TOOL,
  DIY_RECORD_PREPARE_TOOL,
  DIY_RECORD_READ_TOOL,
  DIY_RECORD_STOP_TOOL,
} from '../../unit';

describe('录制工具家族：描述符与运行时由同一份 module 给出', () => {
  it('★ 描述符按「开始 → 读取 → 结束」排齐，名字与工具面一致', () => {
    expect(recordToolDescriptors.map((one) => one.name)).toEqual([
      DIY_RECORD_PREPARE_TOOL,
      DIY_RECORD_READ_TOOL,
      DIY_RECORD_DETAIL_TOOL,
      DIY_RECORD_STOP_TOOL,
    ]);
  });

  it('★ 运行时带齐 ctx / store，默认状态每次独立', () => {
    const ctx = { get: () => undefined } as never;
    const store = {} as never;
    const runtime = recordToolRuntimeOf(ctx, store);
    const other = recordToolRuntimeOf(ctx, store);
    expect(runtime.ctx).toBe(ctx);
    expect(runtime.store).toBe(store);
    expect(runtime.deployment).toBe('desktop');
    expect(runtime.flow).toBeUndefined();
    expect(runtime.notices).toBeDefined();
    expect(runtime.segments.size).toBe(0);
    expect(runtime.segments).not.toBe(other.segments);
    expect(runtime.live).not.toBe(other.live);
    expect(runtime.record).not.toBe(other.record);
  });
});
