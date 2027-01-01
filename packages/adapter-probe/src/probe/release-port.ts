import type { ReleaseProbe, TarballHead } from '@dsh-workbench/shared/host-internal/supply';
import { isNewerVersion } from '@dsh-workbench/shared/host-internal/runtime';
import { createReleaseProbe, parseLedgerVersion } from '@dsh-workbench/shared/host-internal/supply';

export { isNewerVersion, parseLedgerVersion };

type PublicCall<F> = F extends (options: infer O) => infer R
  ? (options: Omit<O, 'cacheDir' | 'prefix'>) => R
  : never;

export interface ReleasePort {
  latestVersion: PublicCall<ReleaseProbe['latestVersion']>;
  missingReleaseParts: PublicCall<ReleaseProbe['missingReleaseParts']>;
  probeRelease: PublicCall<ReleaseProbe['probeRelease']>;
  versionManifestOf: PublicCall<ReleaseProbe['versionManifestOf']>;
  reset: ReleaseProbe['reset'];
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
