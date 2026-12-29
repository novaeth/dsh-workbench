import type { AdapterSet, BrowserBridgeCapabilities, DshHostContext } from '@dsh-workbench/shared/host-internal';
import { WORKBENCH_ADAPTERS, browserBridgeCapabilitiesOf, browserBridgeOfAdapter } from '@dsh-workbench/shared/host-internal';

function bridgeCapabilitiesOf(ctx: DshHostContext): BrowserBridgeCapabilities | undefined {
  const adapters = ctx.get(WORKBENCH_ADAPTERS, false) as AdapterSet | undefined;
  if (adapters === undefined) return undefined;
  return browserBridgeCapabilitiesOf(browserBridgeOfAdapter(adapters, ctx));
}

export function browserBridgeOn(ctx: DshHostContext): boolean {
  return bridgeCapabilitiesOf(ctx)?.tools ?? true;
}

export function browserRecordOn(ctx: DshHostContext): boolean {
  return bridgeCapabilitiesOf(ctx)?.record ?? true;
}
