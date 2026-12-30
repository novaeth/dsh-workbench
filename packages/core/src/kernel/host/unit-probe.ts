import { needsOf } from '@dsh-workbench/shared/host-internal/base';
import type {
  Need,
  NeedProbeInput,
  UnitCapability,
  UnitManifest,
} from '@dsh-workbench/shared/host-internal/base';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';

export interface UnitProbeOptions {
  readonly seam: Seam;
  readonly runtimeCommands: Readonly<Record<string, string>>;
  readonly force: boolean;
  readonly units: readonly NeedProbeInput[];
}

export interface UnitProbeDeps {
  readonly seam?: Seam | undefined;
  readonly runtimeCommands: Readonly<Record<string, string>>;
  readonly inputs: () => readonly NeedProbeInput[];
  readonly released: (unit: string) => boolean;
  readonly probe?: ((options: UnitProbeOptions) => Promise<readonly UnitCapability[]>) | undefined;
}

export function probeRosterOf(
  manifests: readonly UnitManifest[],
  installed: ReadonlySet<string>,
): readonly UnitManifest[] {
  return manifests.filter((manifest) => installed.has(manifest.id) || needsOf(manifest).length > 0);
}

export function createUnitProbe(deps: UnitProbeDeps) {
  return async (unit: string, force = false, needs?: readonly Need[]): Promise<UnitCapability | undefined> => {
    const { seam, probe } = deps;
    if (seam === undefined || probe === undefined) return undefined;
    const listed = deps.inputs();
    const row = listed.find((input) => input.unit === unit);
    const declared = needs ?? row?.needs;
    if (declared === undefined) return undefined;
    const units =
      needs === undefined
        ? listed
        : row === undefined
          ? [...listed, { unit, needs }]
          : listed.map((input) => (input.unit === unit ? { unit, needs } : input));
    const options: UnitProbeOptions = {
      seam,
      runtimeCommands: deps.runtimeCommands,
      force,
      units,
    };
    const found = (await probe(options)).find((row) => row.unit === unit);
    return found === undefined ? undefined : { ...found, released: deps.released(unit) };
  };
}
