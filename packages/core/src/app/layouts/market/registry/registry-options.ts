import type { Translate } from '@dsh-workbench/shared';
import { registryAddressOf } from '@dsh-workbench/shared';
import type { BundleRegistries } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { RegistryOption } from './registry-choice';

export type { RegistryChoice, RegistryKind, RegistryOption } from './registry-choice';
export {
  customRegistryAllowed,
  registryChoiceFrom,
  registryOfChoice as registryOf,
} from './registry-choice';

export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

const OFFICIAL_NPM_HOST = 'registry.npmjs.org';

const KNOWN_HOSTS: Readonly<Record<string, string>> = {
  [OFFICIAL_NPM_HOST]: 'panels.market.add.registryOfficial',
  'registry.npmmirror.com': 'panels.market.add.registryMirror',
};

export function registryNameKey(host: string): string | undefined {
  return KNOWN_HOSTS[host];
}

function registryKey(url: string | null, resolved: string | null): string {
  const target = url ?? resolved;
  if (target === null) return '';
  const parsed = registryAddressOf(target);
  return parsed.ok ? parsed.address : target;
}

export function registryOptions(registries: BundleRegistries | null): readonly RegistryOption[] {
  const resolved = registries === null ? null : registries.resolved;
  const entries: readonly (string | null)[] = [
    registries === null ? null : registries.registry,
    ...(registries === null ? [] : registries.fallbackRegistries),
    null,
  ];
  const offered: RegistryOption[] = [];
  const keys = new Set<string>();
  for (const entry of entries) {
    const key = registryKey(entry, resolved);
    if (keys.has(key)) continue;
    keys.add(key);
    const url = entry ?? resolved;
    if (url === null) {
      offered.push({
        choice: { kind: 'default', value: '' },
        host: OFFICIAL_NPM_HOST,
        nameKey: 'panels.market.add.registryDefault',
      });
      continue;
    }
    const host = hostOf(url);
    const nameKey = registryNameKey(host);
    offered.push({
      choice: entry === null ? { kind: 'default', value: '' } : { kind: 'url', value: entry },
      host,
      ...(nameKey === undefined ? {} : { nameKey }),
    });
  }
  offered.push({ choice: { kind: 'custom', value: '' } });
  return offered;
}

export function registryName(option: RegistryOption, t: Translate): string {
  if (option.choice.kind === 'custom') return t('panels.market.add.registryCustom');
  if (option.nameKey !== undefined) return t(option.nameKey);
  return option.host ?? t('panels.market.add.registryDefault');
}

export function optionLabel(option: RegistryOption, t: Translate, followLabelKey?: string): string {
  if (option.choice.kind === 'custom') return t('panels.market.add.registryCustom');
  if (option.choice.kind === 'default' && followLabelKey !== undefined) {
    return option.host === undefined
      ? t(followLabelKey)
      : t('panels.market.add.registryWithHost', { name: t(followLabelKey), host: option.host });
  }
  if (option.choice.kind === 'default' && option.nameKey === undefined && option.host !== undefined) {
    return t('panels.market.add.registryWithHost', {
      name: t('panels.market.add.registryDefault'),
      host: option.host,
    });
  }
  if (option.host === undefined) return t('panels.market.add.registryDefault');
  return option.nameKey === undefined
    ? option.host
    : t('panels.market.add.registryWithHost', { name: t(option.nameKey), host: option.host });
}
