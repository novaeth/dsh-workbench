import {
  STORAGE_KEY_MARKET_REGISTRY,
  STORAGE_KEY_MARKET_REGISTRY_CUSTOM,
  registryAddressOf,
} from '@dsh-workbench/shared';
import { rawKey } from '@/shared/hooks/runtime/browser-prefs';
import {
  DEFAULT_REGISTRY_CHOICE,
  parseRegistryChoice,
  type RegistryChoice,
} from '../registry/registry-choice';

export {
  DEFAULT_REGISTRY_CHOICE,
  parseRegistryChoice,
  reconcileRegistryChoice,
} from '../registry/registry-choice';

export interface RegistryPrefs {
  readonly choice: RegistryChoice;
  readonly custom: string;
}

const registryKey = rawKey(STORAGE_KEY_MARKET_REGISTRY);
const registryCustomKey = rawKey(STORAGE_KEY_MARKET_REGISTRY_CUSTOM);

export function readRegistryPrefs(): RegistryPrefs {
  const custom = registryCustomKey.read();
  return {
    choice: parseRegistryChoice(registryKey.read()),
    custom: custom === null ? '' : custom.trim(),
  };
}

export function writeRegistryChoice(choice: RegistryChoice): void {
  if (choice.kind === 'custom') {
    registryKey.write(JSON.stringify({ kind: 'custom', value: '' }));
    return;
  }
  const parsed = choice.kind === 'url' ? registryAddressOf(choice.value) : undefined;
  if (parsed?.ok === true) {
    registryKey.write(JSON.stringify({ kind: 'url', value: parsed.address }));
    return;
  }
  registryKey.write(JSON.stringify(DEFAULT_REGISTRY_CHOICE));
}

export function writeRegistryCustom(value: string): void {
  const text = value.trim();
  registryCustomKey.write(text === '' ? null : text);
}
