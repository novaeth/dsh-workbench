import type { PluginRelease } from '@dsh-workbench/shared';
import type { ReleasePartsCheck, Seam, TarballHead } from '@dsh-workbench/shared/host';
import { createReleaseProbe, isNewerVersion, parseLedgerVersion } from '@dsh-workbench/shared/host';
import { vendorPrefix } from '@dsh-workbench/adapter-runtime';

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

const port = createReleasePort({ prefix: vendorPrefix() });

export const latestVersion = port.latestVersion;
export const missingReleaseParts = port.missingReleaseParts;
export const probeRelease = port.probeRelease;
export const versionManifestOf = port.versionManifestOf;
export const resetReleaseCache = port.reset;
