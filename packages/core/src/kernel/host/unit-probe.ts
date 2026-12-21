import { needsOf } from '@dsh-workbench/shared/host';
import type {
  Need,
  NeedProbeInput,
  RuntimePeerReport,
  Seam,
  UnitCapability,
  UnitManifest,
} from '@dsh-workbench/shared/host';

export interface UnitProbeOptions {
  readonly seam: Seam;
  readonly runtimeCommands: Readonly<Record<string, string>>;
  readonly runtimeReport?: RuntimePeerReport | undefined;
  readonly force: boolean;
  readonly units: readonly NeedProbeInput[];
}

export interface UnitProbeDeps {
  readonly seam?: Seam | undefined;
  readonly runtimeCommands: Readonly<Record<string, string>>;
  readonly runtimeReport?: RuntimePeerReport | undefined;
  readonly inputs: () => readonly NeedProbeInput[];
  readonly released: (unit: string) => boolean;
  readonly probe: (options: UnitProbeOptions) => Promise<readonly UnitCapability[]>;
}

export function probeRosterOf(
  manifests: readonly UnitManifest[],
  installed: ReadonlySet<string>,
): readonly UnitManifest[] {
  return manifests.filter((manifest) => installed.has(manifest.id) || needsOf(manifest).length > 0);
}

export function createUnitProbe(deps: UnitProbeDeps) {
  return async (unit: string, force = false, needs?: readonly Need[]): Promise<UnitCapability | undefined> => {
    const { seam, runtimeReport } = deps;
    if (seam === undefined) return undefined;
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
      ...(runtimeReport === undefined ? {} : { runtimeReport }),
      force,
      units,
    };
    const found = (await deps.probe(options)).find((row) => row.unit === unit);
    return found === undefined ? undefined : { ...found, released: deps.released(unit) };
  };
}
