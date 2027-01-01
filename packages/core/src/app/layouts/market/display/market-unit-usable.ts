import { marketCapabilityUsable } from '@dsh-workbench/shared';
import type { CapabilityPayload } from '@dsh-workbench/shared';

export function marketUnitUsableOf(
  capabilities: Readonly<Record<string, CapabilityPayload>> | null | undefined,
): ReadonlyMap<string, boolean> {
  return new Map(
    Object.entries(capabilities ?? {}).map(([unit, capability]) => [unit, marketCapabilityUsable(capability)]),
  );
}
