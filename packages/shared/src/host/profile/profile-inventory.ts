import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { asRecord, messageOf, recordOf, texts } from '../../contract/guards.js';
import { readJsonAttempt } from '../runtime/fs/read-json.js';

export interface ProfileManifest {
  readonly raw: Readonly<Record<string, unknown>>;
  readonly dependencies: Readonly<Record<string, string>>;
  readonly bundles: readonly string[];
}

export type ProfileManifestRead =
  | { readonly ok: true; readonly manifest: ProfileManifest }
  | { readonly ok: false; readonly problem: string };

export function profileNamesOf(profilesDir: string): readonly string[] {
  try {
    return readdirSync(profilesDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
      .map((entry) => entry.name)
      .filter((name) => existsSync(join(profilesDir, name, 'package.json')))
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

export function dependenciesOf(raw: Readonly<Record<string, unknown>>): Readonly<Record<string, string>> {
  const dependencies: Record<string, string> = {};
  for (const [name, spec] of Object.entries(recordOf(raw.dependencies))) {
    if (typeof spec === 'string') dependencies[name] = spec;
  }
  return dependencies;
}

export function profileManifestFrom(raw: Readonly<Record<string, unknown>>): ProfileManifest {
  return {
    raw,
    dependencies: dependenciesOf(raw),
    bundles: texts(recordOf(recordOf(raw.dsh).profile).bundles),
  };
}

export function profileManifestOf(profileDir: string): ProfileManifestRead {
  const attempt = readJsonAttempt(join(profileDir, 'package.json'));
  if (!attempt.ok) return { ok: false, problem: messageOf(attempt.error) };
  const raw = asRecord(attempt.value);
  if (raw === undefined) return { ok: false, problem: 'package.json 不是一份对象' };
  return { ok: true, manifest: profileManifestFrom(raw) };
}