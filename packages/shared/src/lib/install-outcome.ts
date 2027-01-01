import { gitFailureKindOf } from './git-failure.js';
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

interface HostCopyContext {
  readonly restartHint: string;
  readonly detail: string;
}

const REMOVE_BLOCKED: ReadonlySet<string> = new Set([
  'not-removable',
  'management-required',
  'stop-profile',
  'bundle-in-use',
]);

const REMOVE_BLOCKED_TEXT = ({ restartHint }: HostCopyContext): string =>
  `旧版无法卸载（dsh 不能就地覆盖正在使用的模块），从外部替换也失败。下一步：让用户在终端执行 dsh plugin --profile <名字> add <包>@<版本>，完成后${restartHint}`;

const SPEC_HOST_TEXT =
  '无法连接安装源。Git 地址和 .tgz 直链不经过安装源，需要本机能直接访问或配置代理。如果该模块也发布到了 npm，请改填包名。';

const BUNDLE_LIST_TEXT = ({ restartHint }: HostCopyContext): string =>
  `模块已安装，但 dsh 没有加载它。下一步：让用户按安装详情处理，完成后${restartHint}`;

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

function failureTextOf(key: string): string {
  return (zh as Readonly<Record<string, string>>)[key] ?? key;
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
  const raw = (change.packageResult?.output ?? change.errorDetail ?? '').trim();
  if (raw === '') return '';
  return raw.split('\n').slice(-3).join(' | ');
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

export function installFailureTextOf(outcome: InstallOutcome, restartHint: string): string {
  const context: HostCopyContext = { restartHint, detail: outcome.detail };
  if (REMOVE_BLOCKED.has(outcome.code)) return REMOVE_BLOCKED_TEXT(context);
  if (outcome.code === 'spec-host') return SPEC_HOST_TEXT;
  if (outcome.code === 'bundle-list-failed') return BUNDLE_LIST_TEXT(context);
  if (outcome.code === 'operation-error') {
    return outcome.detail !== '' ? outcome.detail : failureTextOf('panels.market.add.failureGeneric');
  }
  const key = FAILURE_KEYS[outcome.code];
  if (key !== undefined) return failureTextOf(key);
  if (outcome.failed && outcome.code === outcome.verdict) {
    return '操作失败，但没有给出原因，详情见安装输出的对应行。';
  }
  return outcome.code;
}

export function installVerdictPhraseOf(outcome: InstallOutcome, restartHint: string): string {
  switch (outcome.verdict) {
    case 'applied':
      return '安装完成，已生效';
    case 'restart-required':
      return `安装完成，要${restartHint} 才生效`;
    case 'overridden':
      return '被更高层的声明覆盖，本次未生效';
    case 'cancelled':
      return '安装已取消，未生效';
    case 'failed':
      return `安装失败：${installFailureTextOf(outcome, restartHint)}`;
  }
}
