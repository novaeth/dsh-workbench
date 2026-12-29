import {
  createLongTaskRegistryPort,
  type LongTaskRegistryPort,
} from '@dsh-workbench/shared/host-internal';

export interface LongTaskRegistries extends LongTaskRegistryPort {
  dispose(): void;
}

export function createLongTaskRegistries(): LongTaskRegistries {
  return createLongTaskRegistryPort();
}
