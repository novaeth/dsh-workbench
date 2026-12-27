import {
  invalidateCapabilities,
  readCapabilities,
  scheduleCapabilityReprobe,
} from '@/shared/hooks/runtime/capability-store';

export interface GateReleaseLayout {
  readonly panelInfo: {
    getSnapshot(): { readonly activePanelId: unknown };
  };
  selectPanel(panelId: null): void;
}

function releaseCapability(): void {
  invalidateCapabilities();
  void readCapabilities({ mode: 'force', silent: true });
  scheduleCapabilityReprobe();
}

export function releaseGate(layout: GateReleaseLayout): void {
  releaseCapability();
  if (layout.panelInfo.getSnapshot().activePanelId !== null) layout.selectPanel(null);
}
