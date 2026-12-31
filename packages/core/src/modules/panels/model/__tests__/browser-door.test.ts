import { describe, expect, it } from 'vitest';
import type { BrowserBridgePort } from '@dsh-workbench/shared/host-internal/adapters';
import { bridgeOn, noBridgeText, requireBridge } from '../diy-browser/browser-door';

const bridge = { run: async () => ({ stdout: '', exitCode: 0 }) } as unknown as BrowserBridgePort;

describe('browser-door：有没有浏览器桥只此一道门', () => {
  it('★ bridgeOn 认 wire / 空 wire / undefined', () => {
    expect(bridgeOn(undefined)).toBeUndefined();
    expect(bridgeOn({})).toBeUndefined();
    expect(bridgeOn({ bridge })).toBe(bridge);
  });

  it('★★ 六句「没有浏览器桥」都由一个模板拼出', () => {
    expect(noBridgeText('驱动浏览器')).toBe('当前运行时没有浏览器桥，无法驱动浏览器');
    expect(noBridgeText('操作浏览器')).toBe('当前运行时没有浏览器桥，无法操作浏览器');
    expect(noBridgeText('读取录制')).toBe('当前运行时没有浏览器桥，无法读取录制');
    expect(noBridgeText('结束录制')).toBe('当前运行时没有浏览器桥，无法结束录制');
    expect(noBridgeText('读取详情')).toBe('当前运行时没有浏览器桥，无法读取详情');
    expect(noBridgeText('打开录制窗口')).toBe('当前运行时没有浏览器桥，无法打开录制窗口');
  });

  it('★ requireBridge 有桥返回桥，没桥按动作抛同一句话', () => {
    expect(requireBridge({ bridge }, '驱动浏览器')).toBe(bridge);
    expect(() => requireBridge({}, '读取详情')).toThrow('当前运行时没有浏览器桥，无法读取详情');
    expect(() => requireBridge(undefined, '操作浏览器')).toThrow('当前运行时没有浏览器桥，无法操作浏览器');
  });
});
