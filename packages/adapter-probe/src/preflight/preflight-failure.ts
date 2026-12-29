import { installFailureFactsOf } from '../runtime/install-attempt.js';

export type PreflightFailure = 'permission' | 'network' | 'auth' | 'missing' | 'host' | 'unknown';

export function classifyFailure(text: string): PreflightFailure {
  const facts = installFailureFactsOf(text);
  if (facts.kind === 'permission') return 'permission';
  if (facts.kind === 'auth') return 'auth';
  if (facts.network) return 'network';
  if (facts.missing) return 'missing';
  return 'unknown';
}
