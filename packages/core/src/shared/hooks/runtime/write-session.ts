import type { WriteChannel } from '@dsh-workbench/shared';
import { bindRuntimeSlot } from '@/kernel/client/runtime-slot';

export interface WriteSessionRuntime {
  setSource(source: (() => string | undefined) | undefined): void;
  sessionForWrite(channel: WriteChannel): string | undefined;
  dispose(): void;
}

export function createWriteSessionRuntime(): WriteSessionRuntime {
  let sessionSource: (() => string | undefined) | undefined;
  return {
    setSource: (source) => {
      sessionSource = source;
    },
    sessionForWrite: (channel) => (channel === 'actions' ? sessionSource?.() : undefined),
    dispose: () => {
      sessionSource = undefined;
    },
  };
}

const slot = bindRuntimeSlot(createWriteSessionRuntime());

export const installWriteSessionRuntime = slot.install;

export function setWriteSessionSource(source: (() => string | undefined) | undefined): void {
  slot.methods.setSource(source);
}

export function sessionForWrite(channel: WriteChannel): string | undefined {
  return slot.methods.sessionForWrite(channel);
}

export function writeBodyWithSession(
  channel: WriteChannel,
  body: Record<string, unknown>,
  session: string | undefined,
): Record<string, unknown> {
  return channel !== 'actions' || session === undefined ? body : { ...body, session };
}

