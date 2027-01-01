import type { UnitManifestRefusal } from '@dsh-workbench/shared';

export const UNIT_HEALTH_SERVICE = 'workbenchUnitHealth';

export interface UnitHealth {
  failureOf(unit: string): string | undefined;
  refusalOf(unit: string): UnitManifestRefusal | undefined;
  refusals(): readonly UnitManifestRefusal[];
  declaredOf(unit: string): boolean;
}

declare module '@/kernel/host/host-ports' {
  interface HostPorts {
    [UNIT_HEALTH_SERVICE]: UnitHealth;
  }
}

export interface UnitHealthDeps {
  readonly failureOf: (unit: string) => string | undefined;
  readonly units: {
    all(): readonly { readonly unit: string }[];
    refusals(): readonly UnitManifestRefusal[];
  };
}

export function refusalRowsFrom(rows: readonly UnitManifestRefusal[]): UnitManifestRefusal[] {
  const latest = new Map<string, UnitManifestRefusal>();
  for (const one of rows) {
    if (one.unit === '') continue;
    latest.set(one.unit, {
      unit: one.unit,
      ...(one.pkg === undefined ? {} : { pkg: one.pkg }),
      reasons: one.reasons,
    });
  }
  return [...latest.values()];
}

export function createUnitHealth(deps: UnitHealthDeps): UnitHealth {
  return {
    failureOf: (unit) => deps.failureOf(unit),
    refusalOf: (unit) => {
      if (unit === '') return undefined;
      const rows = deps.units.refusals();
      for (let at = rows.length - 1; at >= 0; at -= 1) {
        if (rows[at]?.unit === unit) return rows[at];
      }
      return undefined;
    },
    refusals: () => refusalRowsFrom(deps.units.refusals()),
    declaredOf: (unit) => deps.units.all().some((host) => host.unit === unit),
  };
}
