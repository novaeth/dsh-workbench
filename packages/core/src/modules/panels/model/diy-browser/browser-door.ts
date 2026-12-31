import type { BrowserBridgePort } from '@dsh-workbench/shared/host-internal/adapters';

export interface BridgeHolder {
  readonly bridge?: BrowserBridgePort | undefined;
}

export function noBridgeText(action: string): string {
  return `当前运行时没有浏览器桥，无法${action}`;
}

export function bridgeOn(wire: BridgeHolder | undefined): BrowserBridgePort | undefined {
  return wire?.bridge;
}

export function requireBridge(wire: BridgeHolder | undefined, action: string): BrowserBridgePort {
  const bridge = bridgeOn(wire);
  if (bridge === undefined) throw new Error(noBridgeText(action));
  return bridge;
}
