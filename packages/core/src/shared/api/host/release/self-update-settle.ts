import {
  markerConfirmedOf,
  markerTransitionOf,
  nowIso,
  readSelfUpdateMarkerFile,
  workbenchSelfUpdateMarker,
  writeJsonFile,
} from '@dsh-workbench/shared/host';

export function settlePendingSelfUpdate(running: string | undefined): boolean {
  if (running === undefined || running === '') return false;
  const file = workbenchSelfUpdateMarker();
  const marker = readSelfUpdateMarkerFile(file);
  if (!markerConfirmedOf(marker, running)) return false;
  writeJsonFile(
    file,
    markerTransitionOf({
      kind: 'ok',
      marker: marker ?? {},
      version: running,
      at: nowIso(),
    }),
  );
  return true;
}
