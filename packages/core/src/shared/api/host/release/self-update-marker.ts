import { readSelfUpdateMarkerFile } from '@dsh-workbench/shared/host';

export interface SelfUpdateMarkerRead {
  readonly pkg?: string | undefined;
  readonly state?: string | undefined;
  readonly from?: string | undefined;
  readonly to?: string | undefined;
  readonly at?: string | undefined;
  readonly pid?: number | undefined;
  readonly registry?: string | undefined;
}

export function readSelfUpdateMarker(file: string): SelfUpdateMarkerRead {
  const marker = readSelfUpdateMarkerFile(file);
  if (marker === undefined) return {};
  return {
    ...(marker.pkg === undefined ? {} : { pkg: marker.pkg }),
    ...(marker.state === undefined ? {} : { state: marker.state }),
    ...(marker.from === undefined ? {} : { from: marker.from }),
    ...(marker.to === undefined ? {} : { to: marker.to }),
    ...(marker.at === undefined ? {} : { at: marker.at }),
    ...(marker.pid === undefined ? {} : { pid: marker.pid }),
    ...(marker.registry === undefined ? {} : { registry: marker.registry }),
  };
}
