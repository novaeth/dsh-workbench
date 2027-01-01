import type { PreflightFailure } from '@dsh-workbench/shared/host-internal/supply';
import { installFailureFactsOf } from '../runtime/install-attempt.js';

export type { PreflightFailure };

export function classifyFailure(text: string): PreflightFailure {
  const facts = installFailureFactsOf(text);
  if (facts.kind === 'permission') return 'permission';
  if (facts.kind === 'auth') return 'auth';
  if (facts.network) return 'network';
  if (facts.missing) return 'missing';
  return 'unknown';
}
