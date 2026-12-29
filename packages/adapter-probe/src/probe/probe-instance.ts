import { vendorPrefix } from '@dsh-workbench/adapter-runtime';
import type { BridgeFacts } from '../runtime/bridge-report.js';
import { createReleasePort, type ReleasePort } from './release-port.js';
import { createReleaseBinCache, type ReleaseBinCache } from './probe-release-bins.js';

export interface ProbeInstanceState {
  readonly release: ReleasePort;
  readonly releaseBins: ReleaseBinCache;
  rememberBridgeFacts(facts: BridgeFacts | undefined): void;
  lastBridgeFacts(): BridgeFacts | undefined;
}

export function createProbeInstanceState(): ProbeInstanceState {
  let bridge: BridgeFacts | undefined;
  return {
    release: createReleasePort({ prefix: vendorPrefix() }),
    releaseBins: createReleaseBinCache(),
    rememberBridgeFacts(facts) {
      if (facts !== undefined) bridge = facts;
    },
    lastBridgeFacts() {
      return bridge;
    },
  };
}
