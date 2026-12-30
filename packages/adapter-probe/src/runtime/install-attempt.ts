import { type InstallFailureKind } from '@dsh-workbench/shared/host-internal/base';
import { classifyInstallFailure, storeMismatchIn } from '@dsh-workbench/shared/host-internal/supply';

const TRANSIENT_FETCH_CODES = [
  'ERR_PNPM_FETCH_404',
  'ERR_PNPM_FETCH_5',
  'ERR_PNPM_META_FETCH_FAIL',
  'ERR_PNPM_TARBALL_FETCH',
  'ETIMEDOUT',
  'ECONNRESET',
  'ECONNREFUSED',
  'ECONNABORTED',
  'EAI_AGAIN',
  'ENOTFOUND',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'ENETDOWN',
  'EPROTO',
  'EPIPE',
  'ERR_SOCKET',
  'UND_ERR',
  'socket hang up',
  'onHttpSocketClose',
  'fetch failed',
];

const CERTIFICATE_HINT = /certificate|cert_|self[- ]signed|unable to verify|\btls\b|\bssl\b/;

const NETWORK_HINT =
  /enotfound|etimedout|econnrefused|econnreset|econnaborted|eai_again|eproto|enetunreach|ehostunreach|enetdown|err_socket|und_err|err_pnpm_fetch_5|err_pnpm_meta_fetch_fail|err_pnpm_tarball_fetch|socket hang up|network|proxy|fetch failed|request failed|tls|ssl|certificate|cert_|self[- ]signed|unable to verify|tlssocket|onhttpsocketclose/;

const MISSING_HINT = /command not found|not found|no such file|enoent/;

export interface InstallAttemptFacts {
  readonly kind: InstallFailureKind;
  readonly transient: boolean;
  readonly storeMismatch: boolean;
  readonly network: boolean;
  readonly missing: boolean;
  readonly unresolved: boolean;
}

export type InstallRecovery = 'retry' | 'clear-store' | 'none';

export type InstallRecoveryPolicy = 'transient-retry' | 'store-heal' | 'self-update';

export function installFailureFactsOf(text: string, unresolved = false): InstallAttemptFacts {
  const lower = text.toLowerCase();
  return {
    kind: classifyInstallFailure(text),
    transient: TRANSIENT_FETCH_CODES.some((code) => text.includes(code)) || CERTIFICATE_HINT.test(lower),
    storeMismatch: storeMismatchIn(text),
    network: NETWORK_HINT.test(lower),
    missing: MISSING_HINT.test(lower),
    unresolved,
  };
}

export function recoveryOf(facts: InstallAttemptFacts, policy: InstallRecoveryPolicy): InstallRecovery {
  if (policy === 'self-update') return facts.unresolved ? 'clear-store' : 'none';
  if (policy === 'store-heal') return facts.storeMismatch ? 'clear-store' : 'none';
  if (facts.storeMismatch || facts.unresolved) return 'clear-store';
  if (facts.transient) return 'retry';
  return 'none';
}
