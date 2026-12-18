import {
  bumpCapabilityEpoch,
  runCapabilityRead,
  scheduleCapabilityReprobe,
} from '@/shared/hooks/runtime/use-capabilities';

export function releaseCapability(): void {
  bumpCapabilityEpoch();
  void runCapabilityRead({ force: true, silent: true });
  scheduleCapabilityReprobe();
}
