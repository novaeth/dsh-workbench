import { describe, expect, it } from 'vitest';
import type { AdapterSet } from '../adapters.js';
import type { BrowserBridgePort } from '../browser-bridge.js';
import { browserBridgeCapabilitiesOf, browserBridgeOfAdapter, browserRecordOn, runtimeCapabilitiesOf } from '../adapter-capabilities.js';

const ctx = { get: () => undefined } as never;

function bridgeOf(overrides: Partial<BrowserBridgePort> = {}): BrowserBridgePort {
  return {
    tools: () => [],
    run: async () => ({ ok: true, stdout: '', stderr: '', exitCode: 0, timedOut: false, truncated: false }),
    ...overrides,
  };
}

function setOf(input: { browserBridge?: BrowserBridgePort; runtimeBridge?: BrowserBridgePort }): AdapterSet {
  return {
    browserBridge: input.browserBridge,
    runtime: {
      packageRoot: () => '/tmp/fake',
      capabilities: () => ({ console: false, pluginMarket: false, browserBridge: false }),
      commands: () => ({}),
      runners: () => ({}),
      health: () => ({}),
      seed: () => undefined,
      ...(input.runtimeBridge === undefined ? {} : { browserBridge: () => input.runtimeBridge }),
    },
  } as unknown as AdapterSet;
}

describe('浏览器桥端口与能力派生', () => {
  it('顶层端口优先，旧 runtime 位置作为兼容回落', () => {
    const top = bridgeOf();
    const legacy = bridgeOf();
    expect(browserBridgeOfAdapter(setOf({ browserBridge: top, runtimeBridge: legacy }), ctx)).toBe(top);
    expect(browserBridgeOfAdapter(setOf({ runtimeBridge: legacy }), ctx)).toBe(legacy);
    expect(browserBridgeOfAdapter(setOf({}), ctx)).toBeUndefined();
  });

  it('端口没声明能力 → tools / record 都可用；显式 false 才关', () => {
    expect(browserBridgeCapabilitiesOf(undefined)).toEqual({ tools: false, record: false });
    expect(browserBridgeCapabilitiesOf(bridgeOf())).toEqual({ tools: true, record: true });
    expect(browserBridgeCapabilitiesOf(bridgeOf({ capabilities: () => ({ tools: false, record: true }) }))).toEqual({ tools: false, record: true });
  });

  it('有效能力由端口在场派生，不看 runtime.capabilities 的浏览器布尔', () => {
    expect(runtimeCapabilitiesOf(setOf({}), ctx)).toEqual({ console: false, pluginMarket: false, browserBridge: false });
    expect(runtimeCapabilitiesOf(setOf({ browserBridge: bridgeOf() }), ctx).browserBridge).toBe(true);
    expect(runtimeCapabilitiesOf(setOf({ browserBridge: bridgeOf({ capabilities: () => ({ tools: false, record: true }) }) }), ctx).browserBridge).toBe(false);
  });

  it('录制开关跟着端口的能力声明走', () => {
    expect(browserRecordOn(setOf({ browserBridge: bridgeOf() }), ctx)).toBe(true);
    expect(browserRecordOn(setOf({ browserBridge: bridgeOf({ capabilities: () => ({ tools: true, record: false }) }) }), ctx)).toBe(false);
    expect(browserRecordOn(setOf({}), ctx)).toBe(false);
  });
});
