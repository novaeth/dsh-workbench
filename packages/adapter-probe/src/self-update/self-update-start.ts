import { join } from 'node:path';
import { nowIso } from '@dsh-workbench/shared/host-internal/runtime';
import { type SelfUpdatePaths, type SelfUpdateRequest } from '@dsh-workbench/shared/host-internal/adapters';
import { markerTransitionOf, type SelfUpdateMarker } from '@dsh-workbench/shared/host-internal/supply';
import { selfUpdateCliFor, type SelfUpdateProcess } from './self-update-cli.js';
import { recoveryCommand, SELF_UPDATE_PACKAGES } from './self-update-plan.js';
import { migrationReportOf } from './version/version-migrate.js';

export interface SelfUpdateStartOptions {
  readonly proc?: SelfUpdateProcess | undefined;
  readonly exists?: ((path: string) => boolean) | undefined;
  readonly at?: string | undefined;
}

export interface SelfUpdateStartState {
  readonly paths: SelfUpdatePaths;
  readonly profileDir: string;
  readonly version: string;
  readonly packages: readonly string[];
  readonly migration: boolean;
  readonly rescue: string;
  readonly markerPath: string;
  readonly logPath: string;
  readonly marker: SelfUpdateMarker;
}

export function selfUpdateStartOf(
  request: SelfUpdateRequest,
  paths: SelfUpdatePaths,
  options: SelfUpdateStartOptions = {},
): SelfUpdateStartState {
  const profileDir = join(request.dshHome, 'profiles', request.profile);
  const version = request.to === '' ? request.from : request.to;
  const packages = request.packages ?? SELF_UPDATE_PACKAGES;
  const migration = migrationReportOf({ profileDir, packages }).needed;
  const at = options.at ?? nowIso();
  return {
    paths,
    profileDir,
    version,
    packages,
    migration,
    rescue: recoveryCommand({
      profile: request.profile,
      pkg: request.pkg,
      version: request.to === '' ? 'latest' : request.to,
      cli: selfUpdateCliFor(request.profile, options.proc, options.exists),
    }),
    markerPath: paths.marker,
    logPath: paths.log,
    marker: markerTransitionOf({ kind: 'start', request, at, migration }),
  };
}
