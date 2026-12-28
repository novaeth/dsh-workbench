import type {
  BundleChange,
  BundleInspectionAccepted,
  BundleInspectionPlugin,
  BundleInspectProblem,
  BundleInstallPayload,
} from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { AddModuleProblem } from './add-module-session-types';

export const INSPECT_TIMEOUT_MS = 20_000;

export type InspectOutcome =
  | { readonly kind: 'accepted'; readonly inspection: BundleInspectionAccepted | BundleInspectionPlugin }
  | { readonly kind: 'refused'; readonly problem: BundleInspectProblem; readonly reason: string }
  | { readonly kind: 'failed'; readonly message: string }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'timeout' };

export type InspectionSettle =
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'failure'; readonly message: string }
  | { readonly kind: 'problem'; readonly problem: AddModuleProblem }
  | { readonly kind: 'inspection'; readonly inspection: BundleInspectionAccepted | BundleInspectionPlugin };

export function inspectionSettleOf(outcome: InspectOutcome, timeoutText: string): InspectionSettle {
  if (outcome.kind === 'cancelled') return { kind: 'cancelled' };
  if (outcome.kind === 'timeout') return { kind: 'failure', message: timeoutText };
  if (outcome.kind === 'failed') return { kind: 'failure', message: outcome.message };
  if (outcome.kind === 'refused') {
    return { kind: 'problem', problem: { problem: outcome.problem, reason: outcome.reason } };
  }
  return { kind: 'inspection', inspection: outcome.inspection };
}

export function installPayloadOf(value: unknown): BundleInstallPayload | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Readonly<Record<string, unknown>>;
  if (record['change'] === undefined || record['module'] === undefined || record['supply'] === undefined) {
    return null;
  }
  return value as BundleInstallPayload;
}

export function removeChangeOf(value: unknown): BundleChange | null {
  if (typeof value !== 'object' || value === null) return null;
  const change = (value as Readonly<Record<string, unknown>>)['change'];
  return typeof change === 'object' && change !== null ? (change as BundleChange) : null;
}
