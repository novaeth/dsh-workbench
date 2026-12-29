import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import { createBootGate } from '../boot-gate';
import { dataReadGateOpen, openDataReadGate, resetDataReadGate, subscribeDataReadGate } from '@/shared/hooks/data/data-read-gate';

const sourceOf = (relative: string): string =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

beforeEach(() => resetDataReadGate());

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

  it('★ 启动页只有一个出口会放行：close（就绪 / 先进入工作台 / 销毁）', () => {
    const gate = sourceOf('../boot-gate.ts');
    expect(gate.match(/openDataReadGate\(\)/gu)).toHaveLength(2);
  });

  it('★ 门自己建不起来时也放行', () => {
    const client = sourceOf('../../../units/slots.ts');
    expect(client).toContain('openDataReadGate();');
  });

  it('★ 卡片读的开关挂在 useApiResource 上', () => {
    const hook = sourceOf('../../../../shared/hooks/data/use-api-resource.ts');
    expect(hook).toContain('dataReadGateOpen');
    expect(hook).toContain('subscribeDataReadGate');
  });
});
