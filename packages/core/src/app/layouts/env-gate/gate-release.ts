import { releaseCapability } from './gate-release-capability';

export interface GateReleaseLayout {
  readonly panelInfo: {
    getSnapshot(): { readonly activePanelId: unknown };
  };
  selectPanel(panelId: null): void;
}

export function releaseGate(layout: GateReleaseLayout): void {
  releaseCapability();
  if (layout.panelInfo.getSnapshot().activePanelId !== null) layout.selectPanel(null);
}
