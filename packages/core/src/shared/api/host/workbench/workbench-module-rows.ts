import { existsSync, readFileSync } from 'node:fs';
import { type DshHostContext } from '@dsh-workbench/shared/host-internal/dsh';
import { patchFilePathOf, writePatchFile } from '@dsh-workbench/shared/host-internal/plugin';
import { setModuleRowsDisabled } from '@dsh-workbench/shared/host-internal/profile';
import { workbenchWanted, type SidebarEditionDeps } from './sidebar-edition';
import { logLineOf } from '@dsh-workbench/shared/host-internal/text';

function patchPathOf(deps: SidebarEditionDeps): string | null {
  return deps.profileDir === null ? null : patchFilePathOf(deps.profileDir);
}

function toggle(deps: SidebarEditionDeps, disabled: boolean): boolean {
  const path = patchPathOf(deps);
  if (path === null || !existsSync(path)) return false;
  try {
    const text = readFileSync(path, 'utf8');
    const next = setModuleRowsDisabled(text, disabled);
    if (next === text) return false;
    writePatchFile(path, next);
    return true;
  } catch (error) {
    deps.warn?.(logLineOf(`模块行没有${disabled ? '停掉' : '恢复'}：${String(error)}`));
    return false;
  }
}

export function releaseWorkbenchModuleRows(deps: SidebarEditionDeps): boolean {
  return workbenchWanted(deps) ? false : toggle(deps, true);
}

export function restoreWorkbenchModuleRows(deps: SidebarEditionDeps): boolean {
  return toggle(deps, false);
}

export function mountWorkbenchModuleRows(ctx: DshHostContext, deps: SidebarEditionDeps): void {
  restoreWorkbenchModuleRows(deps);
  ctx.effect(() => () => {
    releaseWorkbenchModuleRows(deps);
  }, 'dsh-workbench: 卸载时把模块行一起停掉（它们离不开工作台的 kit）');
}
