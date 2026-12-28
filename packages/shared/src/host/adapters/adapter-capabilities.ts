import type { DshHostContext } from '../../api/dsh.js';
import type { RuntimeCapabilities } from '../../contract/capabilities.js';
import type { AdapterSet } from './adapters.js';
import type { BrowserBridgeCapabilities, BrowserBridgePort } from './browser-bridge.js';

export function browserBridgeOfAdapter(
  set: Pick<AdapterSet, 'browserBridge' | 'runtime'>,
  ctx: DshHostContext,
): BrowserBridgePort | undefined {
  return set.browserBridge ?? set.runtime.browserBridge?.(ctx);
}

export function browserBridgeCapabilitiesOf(port: BrowserBridgePort | undefined): BrowserBridgeCapabilities {
  if (port === undefined) return { tools: false, record: false };
  const declared = port.capabilities?.();
  return {
    tools: declared?.tools !== false,
    record: declared?.record !== false,
  };
}

export function runtimeCapabilitiesOf(
  set: Pick<AdapterSet, 'browserBridge' | 'runtime'>,
  ctx: DshHostContext,
): RuntimeCapabilities {
  const capabilities = set.runtime.capabilities(ctx);
  const bridge = browserBridgeOfAdapter(set, ctx);
  return { ...capabilities, browserBridge: browserBridgeCapabilitiesOf(bridge).tools };
}

export function browserRecordOn(set: Pick<AdapterSet, 'browserBridge' | 'runtime'>, ctx: DshHostContext): boolean {
  return browserBridgeCapabilitiesOf(browserBridgeOfAdapter(set, ctx)).record;
}
