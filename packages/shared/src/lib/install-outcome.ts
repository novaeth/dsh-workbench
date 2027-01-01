import { gitFailureKindOf } from './git-failure.js';
import { outputTailOf } from './output-tail.js';
import type { BundleApplication, BundleChange } from '../contract/protocol/bundle-install.js';
import { zh } from '../i18n/zh.js';

export interface InstallOutcomeInput {
  readonly application: BundleApplication;
  readonly failedAt?: BundleChange['failedAt'] | undefined;
  readonly errorCode?: BundleChange['errorCode'] | undefined;
  readonly errorDetail?: BundleChange['errorDetail'] | undefined;
  readonly packageResult?: BundleChange['packageResult'] | undefined;
}

export type InstallOutcome =
  | { readonly verdict: 'failed'; readonly failed: true; readonly code: string; readonly detail: string }
  | { readonly verdict: 'cancelled'; readonly failed: true; readonly code: string; readonly detail: string }
  | { readonly verdict: 'applied'; readonly failed: false; readonly code: string; readonly detail: string }
  | { readonly verdict: 'restart-required'; readonly failed: false; readonly code: string; readonly detail: string }
  | { readonly verdict: 'overridden'; readonly failed: false; readonly code: string; readonly detail: string };

/** 失败 / 结论文案的词条引用：`params` 里的占位符由渲染方替换。 */
export interface InstallCopy {
  readonly key: string;
  readonly params?: Readonly<Record<string, string>>;
}

const REMOVE_BLOCKED: ReadonlySet<string> = new Set([
  'not-removable',
  'management-required',
  'stop-profile',
  'bundle-in-use',
]);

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

function copyTextOf(copy: InstallCopy): string {
  const template = (zh as Readonly<Record<string, string>>)[copy.key] ?? copy.key;
  if (copy.params === undefined) return template;
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => copy.params?.[name] ?? whole);
}

function needsCredentials(change: InstallOutcomeInput): boolean {
  const text = `${change.errorDetail ?? ''}\n${change.packageResult?.output ?? ''}`;
  return gitFailureKindOf(text) === 'auth';
}

export function installCodeOf(change: InstallOutcomeInput): string {
  if (change.failedAt === 'spec-host') return 'spec-host';
  const code = change.errorCode ?? change.packageResult?.kind ?? change.application;
  if (code === 'operation-error' && needsCredentials(change)) return 'credentials';
  return code;
}

export function installDetailOf(change: InstallOutcomeInput): string {
  return outputTailOf(change.packageResult?.output ?? change.errorDetail, {
    lines: 3,
    joiner: ' | ',
    trim: 'text',
  });
}

export function installOutcomeOf(change: InstallOutcomeInput): InstallOutcome {
  const verdict = change.application;
  const code = installCodeOf(change);
  const detail = installDetailOf(change);
  switch (verdict) {
    case 'failed':
      return { verdict, failed: true, code, detail };
    case 'cancelled':
      return { verdict, failed: true, code, detail };
    case 'applied':
      return { verdict, failed: false, code, detail };
    case 'restart-required':
      return { verdict, failed: false, code, detail };
    case 'overridden':
      return { verdict, failed: false, code, detail };
  }
}

export function installFailureKeyOf(code: string): string | undefined {
  return FAILURE_KEYS[code];
}

export function installFailureCopyOf(outcome: InstallOutcome, restartHint: string): InstallCopy {
  if (REMOVE_BLOCKED.has(outcome.code)) {
    return { key: 'panels.market.agent.removeBlocked', params: { restartHint } };
  }
  if (outcome.code === 'spec-host') return { key: 'panels.market.agent.specHost' };
  if (outcome.code === 'bundle-list-failed') {
    return { key: 'panels.market.agent.bundleList', params: { restartHint } };
  }
  if (outcome.code === 'operation-error') {
    return outcome.detail !== ''
      ? { key: 'panels.market.agent.rawDetail', params: { detail: outcome.detail } }
      : { key: 'panels.market.add.failureGeneric' };
  }
  const key = FAILURE_KEYS[outcome.code];
  if (key !== undefined) return { key };
  if (outcome.failed && outcome.code === outcome.verdict) return { key: 'panels.market.add.reason.unknown' };
  return { key: 'panels.market.agent.rawDetail', params: { detail: outcome.code } };
}

export function installVerdictCopyOf(outcome: InstallOutcome, restartHint: string): InstallCopy {
  switch (outcome.verdict) {
    case 'applied':
      return { key: 'panels.market.agent.verdict.applied' };
    case 'restart-required':
      return { key: 'panels.market.agent.verdict.restart', params: { restartHint } };
    case 'overridden':
      return { key: 'panels.market.agent.verdict.overridden' };
    case 'cancelled':
      return { key: 'panels.market.agent.verdict.cancelled' };
    case 'failed':
      return {
        key: 'panels.market.agent.verdict.failed',
        params: { reason: copyTextOf(installFailureCopyOf(outcome, restartHint)) },
      };
  }
}

export function installFailureTextOf(outcome: InstallOutcome, restartHint: string): string {
  return copyTextOf(installFailureCopyOf(outcome, restartHint));
}

export function installVerdictPhraseOf(outcome: InstallOutcome, restartHint: string): string {
  return copyTextOf(installVerdictCopyOf(outcome, restartHint));
}
