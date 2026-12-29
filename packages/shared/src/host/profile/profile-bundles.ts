import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { writeJsonFile } from '../runtime/fs/fs-write.js';
import { rosterOf } from '../supply/install/installed-module.js';

export const WORKBENCH_BUNDLE = '@dsh-workbench/core';

export type ProfileBundleRefusal = 'no-manifest' | 'broken-manifest' | 'dependency-missing';

export interface ProfileBundleCheck {
  readonly path: string;
  readonly bundle: string;
  readonly bundles: readonly string[];
  readonly selected: boolean;
  readonly repaired: boolean;
  readonly refusal?: ProfileBundleRefusal | undefined;
}

function recordOf(value: unknown): Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null ? (value as Readonly<Record<string, unknown>>) : {};
}

function stringsOf(value: unknown): readonly string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

export function profileBundlesOf(profileDir: string): readonly string[] {
  const manifest = rosterOf(profileDir).manifest;
  return stringsOf(recordOf(recordOf(manifest?.dsh).profile).bundles);
}


export function ensureProfileBundle(profileDir: string, bundle: string = WORKBENCH_BUNDLE): ProfileBundleCheck {
  const path = join(profileDir, 'package.json');
  const manifest = rosterOf(profileDir).manifest;
  if (manifest === undefined || Array.isArray(manifest)) {
    return {
      path,
      bundle,
      bundles: [],
      selected: false,
      repaired: false,
      refusal: existsSync(path) ? 'broken-manifest' : 'no-manifest',
    };
  }
  const dsh = recordOf(manifest.dsh);
  const profile = recordOf(dsh.profile);
  const bundles = stringsOf(profile.bundles);
  if (bundles.includes(bundle)) return { path, bundle, bundles, selected: true, repaired: false };
  if (typeof recordOf(manifest.dependencies)[bundle] !== 'string') {
    return { path, bundle, bundles, selected: false, repaired: false, refusal: 'dependency-missing' };
  }
  const after = [...bundles, bundle];
  writeJsonFile(path, { ...manifest, dsh: { ...dsh, profile: { ...profile, bundles: after } } });
  return { path, bundle, bundles: after, selected: true, repaired: true };
}
