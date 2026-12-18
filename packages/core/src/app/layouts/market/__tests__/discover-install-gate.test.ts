import { describe, expect, it } from 'vitest';
import { installBlockedOf } from '../discover/discover-view';

describe('installBlockedOf：任务终态不再挡住安装按钮', () => {
  it('★ 安装进行中 → 挡住（同一时间只跑一个）', () => {
    expect(installBlockedOf({ requestId: 'r1', spec: 'a', phase: 'installing' } as never)).toBe(true);
  });

  it('★ 已完成 → 放行，能接着装下一个', () => {
    expect(installBlockedOf({ requestId: 'r1', spec: 'a', phase: 'settled' } as never)).toBe(false);
  });

  it('★ 失败 → 放行，能重试', () => {
    expect(installBlockedOf({ requestId: 'r1', spec: 'a', phase: 'failed' } as never)).toBe(false);
  });

  it('没有任务 → 放行', () => {
    expect(installBlockedOf(null)).toBe(false);
  });
});
