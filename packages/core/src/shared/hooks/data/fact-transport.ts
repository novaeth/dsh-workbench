import { createFactChannel, type FactChannel, type FactTransportMode } from '@dsh-workbench/shared';
import { createRuntimeSlot } from '@/kernel/client/runtime-slot';
import { createAdaptiveTransport } from './fact-transports';

export interface FactTransportRuntime {
  readonly channel: FactChannel;
  dispose(): void;
}

export function createFactTransportRuntime(): FactTransportRuntime {
  const channel = createFactChannel({ transport: createAdaptiveTransport() });
  return { channel, dispose: () => {} };
}

const slot = createRuntimeSlot(createFactTransportRuntime());

export const installFactTransportRuntime = slot.install;
export const factTransportRuntime = slot.current;

export function factChannel(): FactChannel {
  return slot.current().channel;
}

export function factTransportMode(): FactTransportMode | null {
  return factChannel().mode();
}

export function subscribeFactTransportMode(listener: (mode: FactTransportMode | null) => void): () => void {
  const channel = factChannel();
  return channel.subscribeMode(() => listener(channel.mode()));
}
