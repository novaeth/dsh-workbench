import { createElement as h } from 'react';
import { IconBrandMarkColor, IconCommand, IconEnv, IconNpm, IconOpencli } from '@dsh-workbench/shared';
import { PluginArtworkDefault } from '@deepseek-ai/dsh-client-ui-primitives';
import type { MarketRow } from './market-row-types';
import type { SharedRow } from './market-rows';

export type PackageKind = 'module' | 'plugin' | 'lib' | 'workbench' | 'command' | 'env';

const SIZE = 28;

const COMMAND_SIZE = 32;

const ARTWORK = 36;

const PACKAGE_ICONS = {
  module: [PluginArtworkDefault, ARTWORK],
  plugin: [IconOpencli, SIZE],
  lib: [IconNpm, SIZE],
  workbench: [IconBrandMarkColor, SIZE],
  command: [IconCommand, COMMAND_SIZE],
  env: [IconEnv, SIZE],
} as const;

export function packageIcon(kind: PackageKind) {
  const [icon, size] = PACKAGE_ICONS[kind];
  return h(icon, { size });
}

export function marketRowKind(row: MarketRow): PackageKind {
  if (row.kind === 'workbench') return 'workbench';
  if (row.kind === 'plugin') return 'plugin';
  return 'module';
}

export function sharedRowKind(row: SharedRow): PackageKind {
  return row.kind === 'extension' ? 'plugin' : 'lib';
}

export type PackageIcon = ReturnType<typeof packageIcon>;
