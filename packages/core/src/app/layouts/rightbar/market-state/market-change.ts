import { installOutcomeOf, type Translate } from '@dsh-workbench/shared';
import type { BundleChange } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { isShippedApplication } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { failureReason } from '../../market/add/add-module-failure';

export function changeOf(value: unknown): BundleChange | undefined {
  const change = (value as { readonly change?: unknown } | null | undefined)?.change;
  if (typeof change !== 'object' || change === null) return undefined;
  return typeof (change as BundleChange).application === 'string' ? (change as BundleChange) : undefined;
}

export function changeFailure(change: BundleChange | undefined, t: Translate): string | undefined {
  if (change === undefined || isShippedApplication(change.application)) return undefined;
  if (change.application === 'cancelled') return undefined;
  const outcome = installOutcomeOf(change);
  return failureReason(outcome.code, outcome.verdict, t, change);
}

export function appliedUnitsOf(value: unknown): readonly string[] {
  const change = changeOf(value);
  if (change?.application !== 'applied') return [];
  const module = (value as { readonly module?: unknown } | null | undefined)?.module;
  if (typeof module !== 'object' || module === null) return [];
  const record = module as { readonly kind?: unknown; readonly unit?: unknown };
  if (record.kind !== 'module') return [];
  return typeof record.unit === 'string' && record.unit !== '' ? [record.unit] : [];
}
