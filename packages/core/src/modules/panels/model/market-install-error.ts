import type { InstallFailure } from '@dsh-workbench/shared';
import { WorkbenchDataError } from '@dsh-workbench/shared/host';

const INSTALL_PROBLEM = {
  permission: '没有写入权限',
  'disk-full': '磁盘空间不足',
  auth: '没有这个源的凭据',
  sandbox: '被系统拦截',
  unknown: '命令失败',
} as const;

const INSTALL_NEXT = {
  permission: '请把这个位置的所有权或写权限改回当前账号，再重试安装。',
  'disk-full': '请清理磁盘空间，再重试安装。',
  auth: '请先在这台机器上配置这个源的凭据，再重试安装。',
  sandbox: '请检查系统安全软件是否拦截了安装，再重试安装。',
  unknown: '请展开下面的输出定位原因，再重试安装。',
} as const;

function originOf(url: string): string {
  const match = /^(https?:\/\/[^/?#]+)/iu.exec(url);
  return match?.[1] ?? url;
}

export function installError(failure: InstallFailure): WorkbenchDataError {
  const stamp = failure.exitCode === null ? '' : `（退出码 ${failure.exitCode}）`;
  const problem =
    failure.kind === 'auth' && failure.registry !== undefined
      ? `源 ${originOf(failure.registry)} 要求登录`
      : INSTALL_PROBLEM[failure.kind];
  return new WorkbenchDataError('install-failed', `${problem}${stamp}。${INSTALL_NEXT[failure.kind]}`, {
    detail: failure.output,
    failure,
  });
}
