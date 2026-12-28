import type { UnitManifest } from '../../contract/unit.js';

export type { NeedKindSpec as NeedKindSpecOf } from '../../contract/needs.js';
export type NeedProbe = 'bin' | 'extension' | 'package' | 'env';

export { NEED_KIND_SPECS } from '../../contract/needs.js';

export const NEED_PROBES: readonly NeedProbe[] = ['bin', 'extension', 'package', 'env'];

export function declaredEnvOf(manifest: UnitManifest): Readonly<Record<string, string | undefined>> {
  const out: Record<string, string | undefined> = {};
  for (const need of manifest.needs ?? []) {
    if (need.kind === 'env') out[need.name] = process.env[need.name];
  }
  return out;
}
