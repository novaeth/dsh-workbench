import type { InstallFailure } from '@dsh-workbench/shared';
import type { ModuleUpdateBlock } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { BundleSupplyFailureCause, BundleSupplyNeed } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import type { Need, NeedState } from '@dsh-workbench/shared/host-internal/unit';
import { WorkbenchDataError } from '@dsh-workbench/shared/host-internal/data';
import { pendingBuildsOfError } from './market-pending-builds';

const INSTALL_PROBLEM = {
  permission: '没有写入权限',
  'disk-full': '磁盘空间不足',
  auth: '没有这个源的凭据',
  sandbox: '被系统拦截',
  unknown: '命令失败',
} as const;

const INSTALL_NEXT = {
  permission: '把这个位置的所有权或写权限改回当前账号，再重试安装。',
  'disk-full': '清理磁盘空间，再重试安装。',
  auth: '先登录这个源，再重试安装。',
  sandbox: '检查系统安全软件是否拦截了安装，再重试安装。',
  unknown: '查看下面的安装输出定位原因，再重试安装。',
} as const;

const NO_OUTPUT_NEXT = '重试一次；仍然失败就发给模块作者。';

function originOf(url: string): string {
  const match = /^(https?:\/\/[^/?#]+)/iu.exec(url);
  return match?.[1] ?? url;
}

function nextOf(failure: InstallFailure): string {
  return failure.kind === 'unknown' && failure.output.trim() === '' ? NO_OUTPUT_NEXT : INSTALL_NEXT[failure.kind];
}

export function installError(failure: InstallFailure): WorkbenchDataError {
  const stamp = failure.exitCode === null ? '' : `（退出码 ${failure.exitCode}）`;
  const problem =
    failure.kind === 'auth' && failure.registry !== undefined
      ? `源 ${originOf(failure.registry)} 要求登录`
      : INSTALL_PROBLEM[failure.kind];
  return new WorkbenchDataError('install-failed', `${problem}${stamp}。${nextOf(failure)}`, {
    detail: failure.output,
    failure,
  });
}


export function installedBlockedText(block: ModuleUpdateBlock | undefined): string {
  if (block === undefined) return '';
  const required = Object.values(block.requirements ?? {})[0];
  return required === undefined ? '' : ` · 要求工作台 ${required}，当前 ${block.runtimeVersion ?? ''}`;
}

export interface SupplyFailureDetail {
  readonly need: BundleSupplyNeed;
  readonly remaining: readonly BundleSupplyNeed[];
  readonly cause: BundleSupplyFailureCause;
}

export class SupplyStepError extends WorkbenchDataError {
  readonly supply: SupplyFailureDetail;

  constructor(cause: unknown, supply: SupplyFailureDetail) {
    const data = cause instanceof WorkbenchDataError ? cause : undefined;
    const message = messageOf(cause);
    super(data?.code ?? 'supply-failed', message, {
      ...(data?.detail === undefined ? {} : { detail: data.detail }),
      ...(data?.failure === undefined ? {} : { failure: data.failure }),
      ...(data?.pendingBuilds === undefined ? {} : { pendingBuilds: data.pendingBuilds }),
    });
    this.name = 'SupplyStepError';
    this.supply = supply;
  }
}

function refOf(need: Pick<NeedState, 'kind' | 'name'>): BundleSupplyNeed {
  return { kind: need.kind, name: need.name };
}

function releaseNeedOf(declared: readonly Need[] | undefined, name: string): Need | undefined {
  return (declared ?? []).find(
    (item) => item.kind === 'bin' && item.name === name && item.install?.kind === 'release',
  );
}

function causeOf(
  cause: unknown,
  state: NeedState,
  declared: readonly Need[] | undefined,
  releaseInstall: boolean,
): BundleSupplyFailureCause {
  if (pendingBuildsOfError(cause) !== undefined) return 'build-blocked';
  if (cause instanceof WorkbenchDataError && cause.code === 'build-blocked') return 'build-blocked';
  if (state.provision !== undefined && state.provision !== 'ready') {
    return state.provision === 'env-missing' ? 'env-missing' : 'no-install-method';
  }
  if (state.kind === 'bin' && releaseNeedOf(declared, state.name) !== undefined) {
    return releaseInstall ? 'command-failed' : 'no-install-method';
  }
  if (state.command === undefined) return 'no-install-method';
  return 'command-failed';
}

export function supplyStepError(
  cause: unknown,
  state: NeedState,
  remaining: readonly NeedState[],
  declared: readonly Need[] | undefined,
  releaseInstall: boolean,
): SupplyStepError {
  return new SupplyStepError(cause, {
    need: refOf(state),
    remaining: remaining.filter((one) => one.required !== false).map(refOf),
    cause: causeOf(cause, state, declared, releaseInstall),
  });
}

export function supplyFailureOf(error: unknown): SupplyFailureDetail | undefined {
  return error instanceof SupplyStepError ? error.supply : undefined;
}
