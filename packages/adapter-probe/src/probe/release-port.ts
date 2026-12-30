import type { PluginRelease } from '@dsh-workbench/shared';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import type { ReleasePartsCheck, TarballHead } from '@dsh-workbench/shared/host-internal/supply';
import { isNewerVersion } from '@dsh-workbench/shared/host-internal/runtime';
import { createReleaseProbe, parseLedgerVersion } from '@dsh-workbench/shared/host-internal/supply';

export { isNewerVersion, parseLedgerVersion };

export interface ReleasePort {
  latestVersion(options: {
    readonly seam: Seam;
    readonly name: string;
    readonly registry: string;
    readonly force?: boolean;
    readonly prereleaseChannels?: readonly string[];
  }): Promise<string | undefined>;
  missingReleaseParts(options: {
    readonly seam: Seam;
    readonly name: string;
    readonly registry: string;
    readonly version: string;
    readonly force?: boolean;
    readonly rootReady?: boolean | undefined;
  }): Promise<ReleasePartsCheck>;
  probeRelease(options: {
    readonly seam: Seam;
    readonly package: string;
    readonly registry?: string | undefined;
    readonly force?: boolean;
    readonly prereleaseChannels?: readonly string[];
  }): Promise<PluginRelease | undefined>;
  versionManifestOf(options: {
    readonly seam: Seam;
    readonly name: string;
    readonly version: string;
    readonly registry: string;
    readonly force?: boolean;
  }): Promise<Readonly<Record<string, unknown>> | undefined>;
  reset(): void;
}

export function createReleasePort(options: {
  readonly prefix: string;
  readonly head?: TarballHead | undefined;
}): ReleasePort {
  const probe = createReleaseProbe(options.head === undefined ? {} : { head: options.head });
  return {
    latestVersion: (call) => probe.latestVersion(call),
    missingReleaseParts: (call) => probe.missingReleaseParts(call),
    probeRelease: (call) => probe.probeRelease({ ...call, prefix: options.prefix }),
    versionManifestOf: (call) => probe.versionManifestOf(call),
    reset: () => {
      probe.reset();
    },
  };
}
