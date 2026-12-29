import {
  markerConfirmedOf,
  nowIso,
  readSelfUpdateMarkerFile,
  workbenchSelfUpdateMarker,
  writeSelfUpdateMarker,
} from '@dsh-workbench/shared/host-internal';

export function settlePendingSelfUpdate(running: string | undefined): boolean {
  if (running === undefined || running === '') return false;
  const file = workbenchSelfUpdateMarker();
  const marker = readSelfUpdateMarkerFile(file);
  if (!markerConfirmedOf(marker, running)) return false;
  writeSelfUpdateMarker(file, { kind: 'ok', version: running, at: nowIso() }, marker ?? {});
  return true;
}
