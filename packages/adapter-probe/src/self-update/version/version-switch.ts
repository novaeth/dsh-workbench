import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { asRecord, parseJsonLoose } from '@dsh-workbench/shared/host-internal/guards';
import { dependenciesOf } from '@dsh-workbench/shared/host-internal/profile';
import {
  entrySnapshotOf,
  generationPointerPath,
  isManagedLinkSpec,
  realDirAt,
  type UpdateJournalCarry,
  type UpdateJournalLink,
  type UpdateJournalRecord,
  type UpdateJournalPointer,
} from '@dsh-workbench/shared/host-internal/supply';
import type { SelfUpdateCarry } from '../self-update-steps.js';
import { versionDirOf, type VersionLink } from './version-dir.js';

export {
  recoverUpdateJournal as recoverVersionSwitch,
  restoreUpdateJournal as restoreVersionSwitch,
} from '@dsh-workbench/shared/host-internal/supply';
export type {
  UpdateJournalRecovery as VersionSwitchRecovery,
  UpdateJournalRecoveryInput as VersionSwitchRecoveryInput,
  UpdateJournalRestoreInput as VersionSwitchRestoreInput,
  UpdateJournalRestoreResult as VersionSwitchRestoreResult,
} from '@dsh-workbench/shared/host-internal/supply';

export interface VersionSwitchJournalInput {
  readonly profileDir: string;
  readonly versionsDir: string;
  readonly versionDir: string;
  readonly from: string;
  readonly to: string;
  readonly links: readonly VersionLink[];
  readonly carry?: SelfUpdateCarry | undefined;
  readonly at: string;
}

const SCOPE = '@dsh-workbench/';

export function switchJournalOf(input: VersionSwitchJournalInput): UpdateJournalRecord {
  const manifestPath = join(input.profileDir, 'package.json');
  const manifestText = readFileSync(manifestPath, 'utf8');
  const raw = asRecord(parseJsonLoose(manifestText));
  const dependencies = raw === undefined ? {} : dependenciesOf(raw);
  const wanted = new Set(input.links.map((link) => link.pkg));
  const removed = Object.entries(dependencies)
    .filter(([pkg, spec]) => pkg.startsWith(SCOPE) && !wanted.has(pkg) && isManagedLinkSpec(spec, input.versionsDir, input.profileDir))
    .map(([pkg]) => linkSnapshotOf({ pkg, link: join(input.profileDir, 'node_modules', pkg) }));
  const manifestDeps = manifestDepsOf(dependencies, [...wanted, ...removed.map((item) => item.pkg)]);
  const carry: UpdateJournalCarry[] = [];
  if (input.carry !== undefined && input.carry.version !== input.to) {
    const kept = versionDirOf(input.versionsDir, input.carry.version);
    for (const pkg of input.carry.packages) {
      const from = join(input.profileDir, 'node_modules', pkg);
      if (!realDirAt(from)) continue;
      carry.push({ pkg, from, to: join(kept, 'node_modules', pkg) });
    }
  }
  return {
    schema: 2,
    state: 'prepared',
    from: input.from,
    to: input.to,
    profileDir: input.profileDir,
    versionsDir: input.versionsDir,
    versionDir: input.versionDir,
    manifestPath,
    manifestText,
    manifestDeps,
    links: input.links.map(linkSnapshotOf),
    ...(removed.length === 0 ? {} : { removed }),
    pointer: pointerSnapshotOf(input.profileDir),
    carry,
    cursor: 0,
    carried: 0,
    at: input.at,
  };
}

function manifestDepsOf(
  dependencies: Readonly<Record<string, string>>,
  packages: readonly string[],
): Readonly<Record<string, string | null>> {
  const deps: Record<string, string | null> = {};
  for (const pkg of packages) {
    const spec = dependencies[pkg];
    deps[pkg] = spec === undefined ? null : spec;
  }
  return deps;
}

function pointerSnapshotOf(profileDir: string): UpdateJournalPointer {
  const path = generationPointerPath(profileDir);
  return { path, ...entrySnapshotOf(path) };
}

function linkSnapshotOf(input: { readonly pkg: string; readonly link: string }): UpdateJournalLink {
  return { pkg: input.pkg, path: input.link, ...entrySnapshotOf(input.link) };
}
