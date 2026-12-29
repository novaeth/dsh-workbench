import {
  STORAGE_KEY_MARKET_REGISTRY,
  STORAGE_KEY_MARKET_REGISTRY_CUSTOM,
  readText,
  writeText,
} from '@dsh-workbench/shared';
import { registryAddressOf } from '@dsh-workbench/shared';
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

export function readRegistryPrefs(): RegistryPrefs {
  const custom = readText(STORAGE_KEY_MARKET_REGISTRY_CUSTOM);
  return {
    choice: parseRegistryChoice(readText(STORAGE_KEY_MARKET_REGISTRY)),
    custom: custom === null ? '' : custom.trim(),
  };
}

export function writeRegistryChoice(choice: RegistryChoice): void {
  if (choice.kind === 'custom') {
    writeText(STORAGE_KEY_MARKET_REGISTRY, JSON.stringify({ kind: 'custom', value: '' }));
    return;
  }
  const parsed = choice.kind === 'url' ? registryAddressOf(choice.value) : undefined;
  if (parsed?.ok === true) {
    writeText(STORAGE_KEY_MARKET_REGISTRY, JSON.stringify({ kind: 'url', value: parsed.address }));
    return;
  }
  writeText(STORAGE_KEY_MARKET_REGISTRY, JSON.stringify(DEFAULT_REGISTRY_CHOICE));
}

export function writeRegistryCustom(value: string): void {
  const text = value.trim();
  writeText(STORAGE_KEY_MARKET_REGISTRY_CUSTOM, text === '' ? null : text);
}
