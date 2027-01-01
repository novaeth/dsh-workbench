import type { Seam } from '../../seam/run.js';

export interface ReleaseProbePublicBaseOptions {
  readonly seam: Seam;
  readonly force?: boolean;
}

export interface ReleaseLatestPublicOptions extends ReleaseProbePublicBaseOptions {
  readonly name: string;
  readonly registry: string;
  readonly prereleaseChannels?: readonly string[];
}

export interface ReleaseMissingPartsPublicOptions extends ReleaseProbePublicBaseOptions {
  readonly name: string;
  readonly registry: string;
  readonly version: string;
  readonly rootReady?: boolean | undefined;
}

export interface ReleaseVersionManifestPublicOptions extends ReleaseProbePublicBaseOptions {
  readonly name: string;
  readonly version: string;
  readonly registry: string;
}

export interface ReleaseProbePublicOptions extends ReleaseProbePublicBaseOptions {
  readonly package: string;
  readonly registry?: string | undefined;
  readonly check?: boolean;
  readonly prereleaseChannels?: readonly string[];
}

export interface ReleaseLatestOptions extends ReleaseLatestPublicOptions {
  readonly cacheDir?: string | undefined;
}

export interface ReleaseMissingPartsOptions extends ReleaseMissingPartsPublicOptions {
  readonly cacheDir?: string | undefined;
}

export interface ReleaseVersionManifestOptions extends ReleaseVersionManifestPublicOptions {
  readonly cacheDir?: string | undefined;
}

export interface ReleaseProbeOptions extends ReleaseProbePublicOptions {
  readonly cacheDir?: string | undefined;
  readonly prefix?: string | undefined;
}
