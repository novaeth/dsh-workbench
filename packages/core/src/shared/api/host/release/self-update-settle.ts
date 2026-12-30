import { workbenchSelfUpdateMarker } from '@dsh-workbench/shared/host-internal/data';
import { nowIso } from '@dsh-workbench/shared/host-internal/runtime';
import {
  markerConfirmedOf,
  readSelfUpdateMarkerFile,
  writeSelfUpdateMarker,
} from '@dsh-workbench/shared/host-internal/supply';

export function settlePendingSelfUpdate(running: string | undefined): boolean {
  if (running === undefined || running === '') return false;
  const file = workbenchSelfUpdateMarker();
  const marker = readSelfUpdateMarkerFile(file);
  if (!markerConfirmedOf(marker, running)) return false;
  writeSelfUpdateMarker(file, { kind: 'ok', version: running, at: nowIso() }, marker ?? {});
  return true;
}
