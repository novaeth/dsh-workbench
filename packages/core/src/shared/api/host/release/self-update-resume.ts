import type { DshHostContext } from '@dsh-workbench/shared/host-internal';
import type { ModulePort } from '@dsh-workbench/shared/host-internal';
import { dshInstallAnchorOf, dshVersionIn, readSelfUpdateMarkerFile, workbenchSelfUpdateMarker } from '@dsh-workbench/shared/host-internal';
import { basename } from 'node:path';
import { warn } from '../host/host-args';

export interface SelfUpdateResumeInput {
  readonly supply: Pick<ModulePort, 'startSelfUpdate'> | undefined;
  readonly home: string;
  readonly profileDir: string | null;
}

export function resumeQueuedSelfUpdate(ctx: DshHostContext, input: SelfUpdateResumeInput): boolean {
  if (input.supply === undefined || input.profileDir === null || input.profileDir === '') return false;
  const marker = readSelfUpdateMarkerFile(workbenchSelfUpdateMarker());
  if (marker === undefined || marker.state !== 'queued' || marker.pkg === undefined) return false;
  const dshVersion = dshVersionIn(dshInstallAnchorOf(ctx));
  const started = input.supply.startSelfUpdate(
    {
      dshHome: input.home,
      profile: basename(input.profileDir),
      pkg: marker.pkg,
      from: marker.from ?? '',
      to: marker.to ?? '',
      ...(marker.registry === undefined ? {} : { registry: marker.registry }),
      ...(marker.packages === undefined ? {} : { packages: marker.packages }),
      ...(dshVersion === undefined ? {} : { dshVersion }),
      pinned: false,
    },
    (message) => warn(ctx, message),
  );
  return started.started;
}
