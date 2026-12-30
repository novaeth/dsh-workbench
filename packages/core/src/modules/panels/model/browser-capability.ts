import type { BrowserBridgeCapabilities } from '@dsh-workbench/shared/host-internal/adapters';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import {
  WORKBENCH_ADAPTERS,
  browserBridgeCapabilitiesOf,
  browserBridgeOfAdapter,
} from '@dsh-workbench/shared/host-internal/adapters';
import { portOf } from '@/kernel/host/host-ports';

function bridgeCapabilitiesOf(ctx: DshHostContext): BrowserBridgeCapabilities | undefined {
  const adapters = portOf(ctx, WORKBENCH_ADAPTERS, false);
  if (adapters === undefined) return undefined;
  return browserBridgeCapabilitiesOf(browserBridgeOfAdapter(adapters, ctx));
}

export function browserBridgeOn(ctx: DshHostContext): boolean {
  return bridgeCapabilitiesOf(ctx)?.tools ?? true;
}

export function browserRecordOn(ctx: DshHostContext): boolean {
  return bridgeCapabilitiesOf(ctx)?.record ?? true;
}
