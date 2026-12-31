import { beforeEach, describe, expect, it } from 'vitest';
import { createBootGate } from '../boot-gate';
import {
  createDataReadGateRuntime,
  dataReadGateOpen,
  installDataReadGateRuntime,
  openDataReadGate,
  subscribeDataReadGate,
} from '@/shared/hooks/data/data-read-gate';

beforeEach(() => installDataReadGateRuntime(createDataReadGateRuntime()));

describe('启动页关闭前不发数据读', () => {
  it('★ 没放行之前一直是关的，放行过就不会再关', () => {
    expect(dataReadGateOpen()).toBe(false);
    openDataReadGate();
    expect(dataReadGateOpen()).toBe(true);
    openDataReadGate();
    expect(dataReadGateOpen()).toBe(true);
  });

  it('★ 放行那一刻通知还在等的卡片读，只通知一次', () => {
    const seen: boolean[] = [];
    const off = subscribeDataReadGate(() => seen.push(dataReadGateOpen()));
    openDataReadGate();
    openDataReadGate();
    off();
    openDataReadGate();
    expect(seen).toEqual([true]);
  });

  it('★ 没有 document 的宿主：建门即放行，不把读永远关着', () => {
    createBootGate({ locale: { bind: () => (key: string) => key } });
    expect(dataReadGateOpen()).toBe(true);
  });



});
