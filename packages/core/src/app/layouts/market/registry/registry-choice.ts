import {
  normalizeRegistry,
  parseJsonLoose,
  registryAddressOf,
  sameRegistryAddress,
} from '@dsh-workbench/shared';

export type RegistryKind = 'default' | 'url' | 'custom';

export interface RegistryChoice {
  readonly kind: RegistryKind;
  readonly value: string;
}

export interface RegistryOption {
  readonly choice: RegistryChoice;
  readonly host?: string;
  readonly nameKey?: string;
}

export const DEFAULT_REGISTRY_CHOICE: RegistryChoice = { kind: 'default', value: '' };

export function customRegistryAllowed(value: string): boolean {
  return registryAddressOf(value).ok;
}

export function normalizedRegistryOf(value: string): string {
  return normalizeRegistry(value);
}

export function sameRegistryUrl(left: string, right: string): boolean {
  return sameRegistryAddress(left, right);
}

export function sameChoiceOf(left: RegistryChoice, right: RegistryChoice): boolean {
  if (left.kind !== right.kind) return false;
  if (left.kind === 'url') return sameRegistryUrl(left.value, right.value);
  return true;
}

export function registryChoiceFrom(registry: string | undefined): RegistryChoice | undefined {
  const value = registry?.trim() ?? '';
  return value === '' ? undefined : { kind: 'custom', value };
}

export function registryOfChoice(choice: RegistryChoice, custom: string): string | undefined {
  if (choice.kind === 'custom') {
    const parsed = registryAddressOf(custom);
    return parsed.ok ? parsed.address : undefined;
  }
  if (choice.value === '') return undefined;
  const parsed = registryAddressOf(choice.value);
  return parsed.ok ? parsed.address : undefined;
}

export function parseRegistryChoice(raw: string | null): RegistryChoice {
  if (raw === null) return DEFAULT_REGISTRY_CHOICE;
  const value = parseJsonLoose(raw);
  if (typeof value !== 'object' || value === null) return DEFAULT_REGISTRY_CHOICE;
  const record = value as { readonly kind?: unknown; readonly value?: unknown };
  if (record.kind === 'default') return DEFAULT_REGISTRY_CHOICE;
  if (record.kind === 'custom') return { kind: 'custom', value: '' };
  if (record.kind !== 'url' || typeof record.value !== 'string') return DEFAULT_REGISTRY_CHOICE;
  const parsed = registryAddressOf(record.value);
  return parsed.ok ? { kind: 'url', value: parsed.address } : DEFAULT_REGISTRY_CHOICE;
}

export function initialChoiceOf(
  current: string | undefined,
  options: readonly RegistryOption[],
  resolved: string | null,
): { readonly choice: RegistryChoice; readonly custom: string } {
  const value = current?.trim() ?? '';
  if (value === '') return { choice: DEFAULT_REGISTRY_CHOICE, custom: '' };
  const matched = options.find(
    (option) => option.choice.kind === 'url' && sameRegistryUrl(option.choice.value, value),
  );
  if (matched !== undefined) return { choice: matched.choice, custom: '' };
  if (resolved !== null && sameRegistryUrl(resolved, value)) {
    const fallback = options.find((option) => option.choice.kind === 'default');
    if (fallback !== undefined) return { choice: fallback.choice, custom: '' };
  }
  return { choice: { kind: 'custom', value: '' }, custom: value };
}

export function reconcileRegistryChoice(
  choice: RegistryChoice,
  choices: readonly RegistryOption[],
): RegistryChoice {
  if (choice.kind !== 'url') return choice;
  return choices.some(
    (option) => option.choice.kind === 'url' && sameRegistryUrl(option.choice.value, choice.value),
  )
    ? choice
    : DEFAULT_REGISTRY_CHOICE;
}
