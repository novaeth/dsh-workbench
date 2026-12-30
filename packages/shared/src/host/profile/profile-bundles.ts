import { recordOf } from '../../contract/guards.js';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { writeJsonFile } from '../runtime/fs/fs-write.js';
import { profileManifestOf } from './profile-inventory.js';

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

export function profileBundlesOf(profileDir: string): readonly string[] {
  const read = profileManifestOf(profileDir);
  return read.ok ? read.manifest.bundles : [];
}

export function ensureProfileBundle(profileDir: string, bundle: string = WORKBENCH_BUNDLE): ProfileBundleCheck {
  const path = join(profileDir, 'package.json');
  const read = profileManifestOf(profileDir);
  if (!read.ok) {
    return {
      path,
      bundle,
      bundles: [],
      selected: false,
      repaired: false,
      refusal: existsSync(path) ? 'broken-manifest' : 'no-manifest',
    };
  }
  const manifest = read.manifest.raw;
  const bundles = read.manifest.bundles;
  if (bundles.includes(bundle)) return { path, bundle, bundles, selected: true, repaired: false };
  if (read.manifest.dependencies[bundle] === undefined) {
    return { path, bundle, bundles, selected: false, repaired: false, refusal: 'dependency-missing' };
  }
  const dsh = recordOf(manifest.dsh);
  const profile = recordOf(dsh.profile);
  const after = [...bundles, bundle];
  writeJsonFile(path, { ...manifest, dsh: { ...dsh, profile: { ...profile, bundles: after } } });
  return { path, bundle, bundles: after, selected: true, repaired: true };
}
