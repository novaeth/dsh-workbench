import type { DshHostContext } from '../../../api/dsh.js';
import { text } from '../../../contract/guards.js';
import { readJsonObject } from '../fs/read-json.js';
import { isValidVersion } from './version.js';
import { satisfiesVersionRequirement } from './version-range.js';

export type DshRequirementSource = 'engines' | 'peer';

export interface DshRequirement {
  readonly pkg: string;
  readonly range: string;
  readonly source: DshRequirementSource;
  readonly peer?: string | undefined;
}

export interface DshManifestFields {
  readonly name?: string | undefined;
  readonly engines?: Readonly<Record<string, unknown>> | undefined;
  readonly peerDependencies?: Readonly<Record<string, unknown>> | undefined;
}

export type DshCompatibility =
  | { readonly verdict: 'compatible' }
  | { readonly verdict: 'incompatible'; readonly requirements: readonly DshRequirement[] }
  | {
      readonly verdict: 'unknown';
      readonly reason: 'no-requirement' | 'peer-only' | 'missing-dsh-version' | 'malformed';
      readonly requirements: readonly DshRequirement[];
    };

export function dshRequirementsOf(manifest: DshManifestFields): readonly DshRequirement[] {
  const pkg = typeof manifest.name === 'string' && manifest.name !== '' ? manifest.name : '(unknown)';
  const engines = manifest.engines ?? {};
  const engineRange = engines['dsh'];
  if (typeof engineRange === 'string' && engineRange.trim() !== '') {
    return [{ pkg, range: engineRange.trim(), source: 'engines' }];
  }
  const peers = manifest.peerDependencies ?? {};
  const found: DshRequirement[] = [];
  for (const [name, range] of Object.entries(peers)) {
    if (name !== '@deepseek-ai/dsh' && !name.startsWith('@deepseek-ai/dsh-')) continue;
    if (typeof range !== 'string' || range.trim() === '') continue;
    found.push({ pkg, range: range.trim(), source: 'peer', peer: name });
  }
  return found;
}

export function dshRequirementKeyOf(requirement: DshRequirement): string {
  if (requirement.source === 'engines') return 'engines.dsh';
  return requirement.peer ?? requirement.pkg;
}

export function dshRequirementRecordOf(
  requirements: readonly DshRequirement[],
): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const requirement of requirements) {
    out[dshRequirementKeyOf(requirement)] = requirement.range;
  }
  return out;
}

export function dshCompatibilityOf(input: {
  readonly requirements: readonly DshRequirement[];
  readonly dshVersion?: string | undefined;
}): DshCompatibility {
  const requirements = input.requirements;
  if (requirements.length === 0) return { verdict: 'unknown', reason: 'no-requirement', requirements };
  const engines = requirements.filter((item) => item.source === 'engines');
  if (engines.length === 0) return { verdict: 'unknown', reason: 'peer-only', requirements };
  const version = input.dshVersion?.trim() ?? '';
  if (!isValidVersion(version)) {
    return { verdict: 'unknown', reason: 'missing-dsh-version', requirements };
  }
  const unsatisfied: DshRequirement[] = [];
  let malformed = false;
  for (const requirement of engines) {
    const verdict = satisfiesVersionRequirement(requirement.range, version, 'runtime');
    if (verdict === 'malformed') {
      malformed = true;
      continue;
    }
    if (verdict === 'unsatisfied') unsatisfied.push(requirement);
  }
  if (unsatisfied.length > 0) return { verdict: 'incompatible', requirements: unsatisfied };
  if (malformed) return { verdict: 'unknown', reason: 'malformed', requirements };
  return { verdict: 'compatible' };
}



export function dshUnsatisfiedOf(input: {
  readonly requirements: readonly DshRequirement[];
  readonly dshVersion?: string | undefined;
}): readonly DshRequirement[] | undefined {
  const version = input.dshVersion?.trim() ?? '';
  if (!isValidVersion(version)) return undefined;
  const engines = input.requirements.filter((item) => item.source === 'engines');
  const judged = engines.length > 0 ? engines : input.requirements;
  const unsatisfied: DshRequirement[] = [];
  for (const requirement of judged) {
    if (satisfiesVersionRequirement(requirement.range, version, 'runtime') !== 'satisfied') {
      unsatisfied.push(requirement);
    }
  }
  return unsatisfied;
}

export function dshInstallAnchorOf(ctx: DshHostContext): string | null {
  const anchor = text(ctx.get('profileContext')?.installAnchor);
  return anchor === '' ? null : anchor;
}


export function dshVersionFrom(
  installAnchor: string | null | undefined,
): { readonly version: string; readonly from: string } | undefined {
  const file = text(installAnchor);
  if (file === '') return undefined;
  const version = readJsonObject(file)?.['version'];
  return typeof version === 'string' && isValidVersion(version) ? { version, from: file } : undefined;
}

export function dshVersionIn(installAnchor: string | null | undefined): string | undefined {
  return dshVersionFrom(installAnchor)?.version;
}
