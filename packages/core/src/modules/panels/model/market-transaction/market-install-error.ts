import type { InstallFailure } from '@dsh-workbench/shared';
import { WorkbenchDataError } from '@dsh-workbench/shared/host-internal/data';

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
