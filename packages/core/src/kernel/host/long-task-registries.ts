import {
  createLongTaskRegistryPort,
  type LongTaskRegistryPort,
} from '@dsh-workbench/shared/host-internal/unit';

export interface LongTaskRegistries extends LongTaskRegistryPort {
  dispose(): void;
}

export function createLongTaskRegistries(): LongTaskRegistries {
  return createLongTaskRegistryPort();
}
