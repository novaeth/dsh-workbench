import type { BundleChange } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { hostSurface } from '@dsh-workbench/shared/host-internal/platform';
import { isFailedApplication } from '@dsh-workbench/shared/host-internal/profile';

const REMOVE_BLOCKED: ReadonlySet<string> = new Set([
  'not-removable',
  'management-required',
  'stop-profile',
  'bundle-in-use',
]);

export function failedOf(change: BundleChange): boolean {
  return isFailedApplication(change.application);
}

export function failureCodeOf(change: BundleChange): string {
  return change.errorCode ?? change.application;
}

export function failureDetailOf(change: BundleChange): string {
  const raw = (change.packageResult?.output ?? change.errorDetail ?? '').trim();
  if (raw === '') return '';
  return raw.split('\n').slice(-3).join(' | ');
}

export function failureTextOf(change: BundleChange): string {
  const code = failureCodeOf(change);
  if (code === 'already-installed') {
    return '它已在这份工作台配置中，本次未能卸载（当前版本的 dsh 不能就地覆盖安装，需要先卸载再安装）';
  }
  const surface = hostSurface();
  if (REMOVE_BLOCKED.has(code)) {
    return `旧版无法卸载（dsh 不能就地覆盖正在使用的模块），从外部替换也失败。下一步：让用户在终端执行 dsh plugin --profile <名字> add <包>@<版本>，完成后${surface.restartHint}`;
  }
  if (code === 'bundle-list-failed') {
    return `模块已安装，但 dsh 没有加载它。下一步：让用户按安装详情处理，完成后${surface.restartHint}`;
  }
  const detail = failureDetailOf(change);
  return code === 'operation-error' && detail !== '' ? detail : code;
}

export function verdictPhraseOf(change: BundleChange): string {
  if (change.application === 'applied') return '安装完成，已生效';
  if (change.application === 'restart-required') {
    return `安装完成，要${hostSurface().restartHint} 才生效`;
  }
  if (change.application === 'overridden') return '被更高层的声明覆盖，本次未生效';
  if (change.application === 'cancelled') return '安装已取消，未生效';
  return `安装失败：${failureTextOf(change)}`;
}
