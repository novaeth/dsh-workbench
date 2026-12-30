import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import type { ModulePort } from '@dsh-workbench/shared/host-internal/adapters';
import { workbenchSelfUpdateMarker } from '@dsh-workbench/shared/host-internal/data';
import { dshInstallAnchorOf, dshVersionIn } from '@dsh-workbench/shared/host-internal/runtime';
import { readSelfUpdateMarkerFile } from '@dsh-workbench/shared/host-internal/supply';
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
