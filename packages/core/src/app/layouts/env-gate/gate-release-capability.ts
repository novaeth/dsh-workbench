import {
  invalidateCapabilities,
  readCapabilities,
  scheduleCapabilityReprobe,
} from '@/shared/hooks/runtime/capability-store';

export function releaseCapability(): void {
  invalidateCapabilities();
  void readCapabilities({ mode: 'force', silent: true });
  scheduleCapabilityReprobe();
}
