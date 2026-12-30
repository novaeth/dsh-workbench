import { describe, expect, it } from 'vitest';
import { WORKBENCH_ADAPTERS } from '@dsh-workbench/shared/host-internal/adapters';
import { browserBridgeOn, browserRecordOn } from '../browser-capability';

function ctxWith(set: unknown): never {
  return {
    get: (key: string) => (key === WORKBENCH_ADAPTERS ? set : undefined),
  } as never;
}

function bridgeOf(capabilities?: { tools: boolean; record: boolean }): unknown {
  return {
    tools: () => [],
    run: async () => ({ ok: true, stdout: '', stderr: '', exitCode: 0, timedOut: false, truncated: false }),
    ...(capabilities === undefined ? {} : { capabilities: () => capabilities }),
  };
}

describe('浏览器桥端口决定浏览器与录制工具在不在', () => {
  it('顶层浏览器桥在 → 浏览器工具注册，和 runtime.capabilities 说什么无关', () => {
    expect(browserBridgeOn(ctxWith({ browserBridge: bridgeOf(), runtime: { capabilities: () => ({ console: false, pluginMarket: false, browserBridge: false }) } }))).toBe(true);
  });

  it('没有桥端口 → 整族工具不出现', () => {
    expect(browserBridgeOn(ctxWith({ runtime: { capabilities: () => ({ console: false, pluginMarket: false, browserBridge: true }) } }))).toBe(false);
  });

  it('旧位置 runtime.browserBridge 仍然生效', () => {
    expect(browserBridgeOn(ctxWith({ browserBridge: undefined, runtime: { capabilities: () => ({ console: false, pluginMarket: false, browserBridge: false }), browserBridge: () => bridgeOf() } }))).toBe(true);
  });

  it('没有适配器集合（纯单元测试 / 降级）→ 照旧注册', () => {
    expect(browserBridgeOn({ get: () => undefined } as never)).toBe(true);
  });

  it('端口自己声明不支持 tools / record → 对应工具族不出现', () => {
    const set = { browserBridge: bridgeOf({ tools: false, record: false }) };
    expect(browserBridgeOn(ctxWith(set))).toBe(false);
    expect(browserRecordOn(ctxWith(set))).toBe(false);
  });

  it('端口没声明能力 → 两项默认可用；record 独立于 tools', () => {
    const declared = { browserBridge: bridgeOf({ tools: true, record: false }) };
    expect(browserBridgeOn(ctxWith(declared))).toBe(true);
    expect(browserRecordOn(ctxWith(declared))).toBe(false);
    expect(browserRecordOn(ctxWith({ browserBridge: bridgeOf() }))).toBe(true);
  });
});
