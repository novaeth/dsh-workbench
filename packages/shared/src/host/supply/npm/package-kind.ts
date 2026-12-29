export { splitNpmSpec } from '../../data/spec.js';
export type { NpmRef } from '../../data/spec.js';
import { asRecord } from '../../../contract/guards.js';
import { dshRecordOf, packageManifestOf, packageNameOf } from '../../unit/face/local-declaration.js';
import { pluginAt } from './plugin-dir.js';
export { hasCommandFile, isCommandFile, pluginManifestOf } from './plugin-dir.js';

export type PackageKind = 'runtime-plugin' | 'dsh-bundle' | 'workbench-module' | 'both' | 'neither';

export interface PackageVerdict {
  readonly kind: PackageKind;
  readonly pkg?: string;
  readonly pluginName?: string;
}


export function dshRouteKindOf(raw: unknown): 'dsh-bundle' | 'workbench-module' | undefined {
  const record = asRecord(raw);
  if (record === undefined) return undefined;
  if ('bundle' in record) return 'dsh-bundle';
  const workbench = asRecord(record['workbench']);
  const unit = workbench?.['unit'];
  return typeof unit === 'string' && unit.trim() !== '' ? 'workbench-module' : undefined;
}

export function dshMarkersOf(raw: unknown): boolean {
  return dshRouteKindOf(raw) !== undefined;
}

export function verdictOf(dir: string, manifestFile: string): PackageVerdict | undefined {
  const plugin = pluginAt(dir, manifestFile);
  if (packageManifestOf(dir) === undefined && plugin === undefined) return undefined;
  const route = dshRouteKindOf(dshRecordOf(dir));
  const kind: PackageKind =
    plugin !== undefined && route !== undefined
      ? 'both'
      : plugin !== undefined
        ? 'runtime-plugin'
        : (route ?? 'neither');
  const pkg = packageNameOf(dir);
  return {
    kind,
    ...(pkg === undefined ? {} : { pkg }),
    ...(plugin?.name === undefined ? {} : { pluginName: plugin.name }),
  };
}

