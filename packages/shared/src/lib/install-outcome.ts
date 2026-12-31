import type { BundleApplication, BundleChange } from '../contract/protocol/bundle-install.js';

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

const CREDENTIAL_TEXT =
  /authentication failed|could not read (username|password)|permission denied \(publickey\)|terminal prompts disabled|host key verification failed|repository not found|no such identity/i;

interface HostCopyContext {
  readonly restartHint: string;
  readonly detail: string;
}

interface InstallFailureCopy {
  readonly key: string;
  readonly hostText: string | ((context: HostCopyContext) => string);
}

const REMOVE_BLOCKED: ReadonlySet<string> = new Set([
  'not-removable',
  'management-required',
  'stop-profile',
  'bundle-in-use',
]);

const REMOVE_BLOCKED_TEXT = ({ restartHint }: HostCopyContext): string =>
  `旧版无法卸载（dsh 不能就地覆盖正在使用的模块），从外部替换也失败。下一步：让用户在终端执行 dsh plugin --profile <名字> add <包>@<版本>，完成后${restartHint}`;

const GENERIC_COPY: InstallFailureCopy = {
  key: 'panels.market.add.failureGeneric',
  hostText: '安装过程中出错。',
};

const REMOVE_BLOCKED_COPY: InstallFailureCopy = {
  key: 'panels.market.add.failureStopProfile',
  hostText: REMOVE_BLOCKED_TEXT,
};

const FAILURE_COPY: Readonly<Record<string, InstallFailureCopy>> = {
  credentials: {
    key: 'panels.market.add.failureCredentials',
    hostText: '这个仓库需要凭证，本机没有它的 git 凭据。请先在终端中执行一次 clone，并配置凭据助手，或改用 SSH 地址后重试。',
  },
  network: { key: 'panels.market.add.failureNetwork', hostText: '网络连接失败' },
  'spec-host': {
    key: 'panels.market.add.failureNetworkHost',
    hostText: '无法连接安装源。Git 地址和 .tgz 直链不经过安装源，需要本机能直接访问或配置代理。如果该模块也发布到了 npm，请改填包名。',
  },
  'not-found': { key: 'panels.market.add.failureNotFound', hostText: '未找到相关模块' },
  'no-matching-version': {
    key: 'panels.market.add.failureNoMatchingVersion',
    hostText: '没有匹配的版本',
  },
  'not-a-module-or-plugin': {
    key: 'panels.market.add.failureNotModuleOrPlugin',
    hostText: '这个包既不是工作台模块，也不是运行时提供的插件，安装了也无法使用',
  },
  'disk-full': { key: 'panels.market.add.failureDiskFull', hostText: '磁盘空间不足，安装已停止' },
  permission: { key: 'panels.market.add.failurePermission', hostText: '没有写入权限，无法安装' },
  'build-blocked': {
    key: 'panels.market.add.failureBuildBlocked',
    hostText: '有依赖的安装脚本需要你允许后才能继续',
  },
  integrity: { key: 'panels.market.add.failureIntegrity', hostText: '下载的安装包校验失败' },
  timeout: { key: 'panels.market.add.failureTimeout', hostText: '安装超时' },
  'pnpm-missing': { key: 'panels.market.add.failurePnpmMissing', hostText: '没有找到 pnpm，无法安装' },
  'already-installed': {
    key: 'panels.market.add.failureInstalled',
    hostText: '它已在这份工作台配置中，本次未能卸载（当前版本的 dsh 不能就地覆盖安装，需要先卸载再安装）',
  },
  'operation-error': {
    key: GENERIC_COPY.key,
    hostText: ({ detail }) => (detail !== '' ? detail : '安装过程中出错。'),
  },
  'incompatible-version': GENERIC_COPY,
  'not-bundle': GENERIC_COPY,
  'invalid-spec': GENERIC_COPY,
  'bundle-in-use': REMOVE_BLOCKED_COPY,
  'not-removable': { key: GENERIC_COPY.key, hostText: REMOVE_BLOCKED_TEXT },
  'stop-profile': REMOVE_BLOCKED_COPY,
  cancelled: { key: 'panels.market.add.failureCancelled', hostText: '操作已取消，没有做任何更改。' },
  'stale-approval': GENERIC_COPY,
  'module-row-failed': {
    key: 'panels.market.add.failureModuleRow',
    hostText: '模块已经安装，但这份工作台配置没有收录它。请重启工作台；如果仍然没有加载，请重新安装这个模块。',
  },
  'bundle-list-failed': {
    key: 'panels.market.add.failureBundleList',
    hostText: ({ restartHint }) =>
      `模块已安装，但 dsh 没有加载它。下一步：让用户按安装详情处理，完成后${restartHint}`,
  },
  'module-row-remove-failed': {
    key: 'panels.market.add.failureModuleRowRemove',
    hostText: '模块已经移除，但 dsh 仍在使用它。请重启工作台。',
  },
  'no-profile-dir': {
    key: 'panels.market.add.failureNoProfileDir',
    hostText: '找不到这份工作台配置的目录，无法安装模块。请在工作台设置里检查配置目录，或重新安装工作台。',
  },
};

function needsCredentials(change: InstallOutcomeInput): boolean {
  const text = `${change.errorDetail ?? ''}\n${change.packageResult?.output ?? ''}`;
  return CREDENTIAL_TEXT.test(text);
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
  return FAILURE_COPY[code]?.key;
}

export function installFailureTextOf(outcome: InstallOutcome, restartHint: string): string {
  if (REMOVE_BLOCKED.has(outcome.code)) {
    return REMOVE_BLOCKED_TEXT({ restartHint, detail: outcome.detail });
  }
  const copy = FAILURE_COPY[outcome.code];
  if (copy !== undefined) {
    return typeof copy.hostText === 'string'
      ? copy.hostText
      : copy.hostText({ restartHint, detail: outcome.detail });
  }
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
