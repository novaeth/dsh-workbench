import { verdictOf } from './result.mjs';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { scopedPackagesOf, scopedRosterOf } from '@dsh-workbench/shared/host-internal/workspace';

import { discoverModulePackages, discoverPackageRoster } from './discover.mjs';

export function scopedPackages(packages, scope) {
  return scopedPackagesOf(packages, scope);
}

export function scopedModulePackages(options = {}) {
  return scopedPackages(discoverModulePackages({ root: options.root ?? process.cwd() }), options.scope);
}

export function scopeNote(scope) {
  return scope === undefined
    ? ''
    : `（本次只检查 ${[...scope].join(' / ')}；单元重复 / 供应冲突 / 工作台指向模块按全工作区校验）`;
}

export function modulePackagesOf(options = {}) {
  return scopedRosterOf(discoverPackageRoster({ root: process.cwd() }), options.scope)
    .modulePackages()
    .map((pkg) => ({ ...pkg }));
}

export function skipReport(note) {
  return verdictOf({ skip: note });
}

export function moduleTargets(options, configFile, howToJoin, emptyReason, missingReason) {
  const modulePackages = modulePackagesOf(options);
  if (modulePackages.length === 0) return { skip: skipReport(emptyReason) };
  const declared = modulePackages.filter((pkg) => existsSync(join(pkg.dir, configFile)));
  if (declared.length === 0) {
    return {
      skip: skipReport(
        `${modulePackages.length} 个模块包都没有 ${configFile} —— ${missingReason}（不代表没有问题）。\n  ${howToJoin}`,
      ),
    };
  }
  return { modulePackages, declared };
}
