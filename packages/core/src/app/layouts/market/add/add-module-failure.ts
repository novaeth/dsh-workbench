import type { Translate } from '@dsh-workbench/shared';
import type {
  BundleChange,
  BundleInspectProblem,
  BundleSupplyFailureCause,
  RestartReason,
} from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { hostActionKey, hostRequirementParams } from '../../host-requirement';
import { marketWriteResultOf, type MarketWriteKind } from '../market-write-result';

export type AddModuleResultKind =
  | 'plugin'
  | 'failed'
  | 'cancelled'
  | 'overridden'
  | 'restart'
  | 'took-effect'
  | 'supply-failed'
  | 'quiet';

const RESULT_KIND_OF: Readonly<Record<MarketWriteKind, AddModuleResultKind>> = {
  effective: 'took-effect',
  partial: 'supply-failed',
  written: 'restart',
  overridden: 'overridden',
  failed: 'failed',
  cancelled: 'cancelled',
  'not-a-module': 'quiet',
};

export function resultKindOf(input: {
  readonly change: Pick<BundleChange, 'application'> & { readonly stage?: BundleChange['stage'] | undefined };
  readonly supplyState: string;
  readonly plugin: boolean;
}): AddModuleResultKind {
  if (input.plugin) return 'plugin';
  const supply =
    input.supplyState === 'not-a-module' || input.supplyState === 'failed' ? input.supplyState : undefined;
  const kind = marketWriteResultOf(input.change, supply).kind;
  return RESULT_KIND_OF[kind];
}

const PROBLEM_KEYS: Readonly<Record<BundleInspectProblem, string>> = {
  'invalid-spec': 'panels.market.add.problemInvalid',
  'already-installed': 'panels.market.add.problemInstalled',
  'not-found': 'panels.market.add.problemNotFound',
  'not-a-package': 'panels.market.add.problemNotPackage',
  'not-a-bundle': 'panels.market.add.problemNotBundle',
  'not-a-workbench-module': 'panels.market.add.problemNotWorkbenchModule',
  'not-a-module-or-plugin': 'panels.market.add.problemNotModuleOrPlugin',
  'module-builtin-missing': 'panels.market.add.problemBuiltinMissing',
  network: 'panels.market.add.problemNetwork',
  unknown: 'panels.market.add.problemUnknown',
};

export function problemKey(problem: BundleInspectProblem): string {
  return PROBLEM_KEYS[problem] ?? PROBLEM_KEYS.unknown;
}

const CREDENTIAL_TEXT =
  /authentication failed|could not read (username|password)|permission denied \(publickey\)|terminal prompts disabled|host key verification failed|repository not found|no such identity/i;

const FAILURE_KEYS: Readonly<Record<string, string>> = {
  credentials: 'panels.market.add.failureCredentials',
  network: 'panels.market.add.failureNetwork',
  'spec-host': 'panels.market.add.failureNetworkHost',
  'not-found': 'panels.market.add.failureNotFound',
  'no-matching-version': 'panels.market.add.failureNoMatchingVersion',
  'not-a-module-or-plugin': 'panels.market.add.failureNotModuleOrPlugin',
  'disk-full': 'panels.market.add.failureDiskFull',
  permission: 'panels.market.add.failurePermission',
  'build-blocked': 'panels.market.add.failureBuildBlocked',
  integrity: 'panels.market.add.failureIntegrity',
  timeout: 'panels.market.add.failureTimeout',
  'pnpm-missing': 'panels.market.add.failurePnpmMissing',
  'already-installed': 'panels.market.add.failureInstalled',
  'operation-error': 'panels.market.add.failureGeneric',
  'incompatible-version': 'panels.market.add.failureGeneric',
  'not-bundle': 'panels.market.add.failureGeneric',
  'invalid-spec': 'panels.market.add.failureGeneric',
  'bundle-in-use': 'panels.market.add.failureStopProfile',
  'not-removable': 'panels.market.add.failureGeneric',
  'stop-profile': 'panels.market.add.failureStopProfile',
  cancelled: 'panels.market.add.failureCancelled',
  'stale-approval': 'panels.market.add.failureGeneric',
  'module-row-failed': 'panels.market.add.failureModuleRow',
  'bundle-list-failed': 'panels.market.add.failureBundleList',
  'module-row-remove-failed': 'panels.market.add.failureModuleRowRemove',
  'no-profile-dir': 'panels.market.add.failureNoProfileDir',
};

function needsCredentials(change: BundleChange): boolean {
  const text = `${change.errorDetail ?? ''}\n${change.packageResult?.output ?? ''}`;
  return CREDENTIAL_TEXT.test(text);
}

export function failureCode(change: BundleChange): string {
  if (change.failedAt === 'spec-host') return 'spec-host';
  const code = change.errorCode ?? change.packageResult?.kind ?? change.application;
  if (code === 'operation-error' && needsCredentials(change)) return 'credentials';
  return code;
}

export function failureReasonKey(code: string): string | undefined {
  return FAILURE_KEYS[code];
}

export function failureReason(code: string, application: string, t: Translate, change?: BundleChange): string {
  if (code === 'incompatible-version') {
    const issue = change?.incompatible?.[0];
    const params = hostRequirementParams(issue?.requirements, issue?.runtimeVersion);
    if (params !== undefined) {
      return `${t('panels.market.needsHostVersion', params)} ${t(hostActionKey())}`;
    }
  }
  const key = failureReasonKey(code);
  if (key !== undefined) return t(key);
  if (code === application) {
    const detail = (change?.errorDetail ?? '').trim();
    const first = detail.split('\n').map((line) => line.trim()).find((line) => line !== '');
    if (first !== undefined) return first;
    return t('panels.market.add.reason.unknown');
  }
  return code;
}

const SUPPLY_KEYS: Readonly<Record<string, string | undefined>> = {
  'pending-restart': 'panels.market.add.supplyPending',
  failed: 'panels.market.add.supplyFailed',
  'not-a-module': 'panels.market.add.notModule',
  'no-needs': undefined,
};

export function supplyKey(state: string): string | undefined {
  return SUPPLY_KEYS[state];
}

const SUPPLY_CAUSE_KEYS: Readonly<Record<BundleSupplyFailureCause, string>> = {
  'build-blocked': 'panels.market.add.supplyCauseBuildBlocked',
  'env-missing': 'panels.market.add.supplyCauseEnvMissing',
  'no-install-method': 'panels.market.add.supplyCauseNoInstallMethod',
  'command-failed': 'panels.market.add.supplyCauseCommandFailed',
};

export function supplyCauseKey(cause: BundleSupplyFailureCause): string {
  return SUPPLY_CAUSE_KEYS[cause];
}

export function restartWhyKey(reason: RestartReason | undefined): string | undefined {
  return reason === undefined ? undefined : `panels.market.add.restartWhy.${reason}`;
}

export function restartWhy(change: BundleChange, t: Translate): string | undefined {
  const key = restartWhyKey(change.restartReason);
  if (key === undefined) return undefined;
  return t('panels.market.add.restartWhy', { reason: t(key) });
}

export function verdictKey(change: BundleChange): string {
  if (change.application === 'overridden') return 'panels.market.failure.code.overridden';
  if (change.stage === 'remove') {
    return change.application === 'restart-required'
      ? 'panels.market.add.removedRestart'
      : 'panels.market.add.removed';
  }
  if (change.application === 'applied') return 'panels.market.add.doneApplied';
  if (change.application === 'restart-required') return 'panels.market.add.doneRestart';
  if (change.application === 'cancelled') return 'panels.market.add.cancelled';
  return 'panels.market.add.failed';
}
