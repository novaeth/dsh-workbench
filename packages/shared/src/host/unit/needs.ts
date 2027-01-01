import type { UnitManifest } from '../../contract/unit.js';

export type { NeedKindSpec as NeedKindSpecOf } from '../../contract/needs.js';
export { NEED_KIND_SPECS } from '../../contract/needs.js';


export function declaredEnvOf(manifest: UnitManifest): Readonly<Record<string, string | undefined>> {
  const out: Record<string, string | undefined> = {};
  for (const need of manifest.needs ?? []) {
    if (need.kind === 'env') out[need.name] = process.env[need.name];
  }
  return out;
}
