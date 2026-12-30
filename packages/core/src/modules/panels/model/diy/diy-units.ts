import {
  recordOf,
  text as asText,
  type DshHostContext,
  type DshToolRunContext,
} from '@dsh-workbench/shared/host-internal/base';
import { adaptersOf } from '@dsh-workbench/shared/host-internal/adapters';
import { sessionIdOf, sessionWorkspace } from '@dsh-workbench/shared/host-internal/unit';
import { insideRoot, modulesIn } from '@/shared/api/host/diy/diy-modules';
import { sessionWorkspaceOf } from '@/shared/api/host/workbench/workspace-root';

export async function workspaceOf(
  ctx: DshHostContext,
  exec: DshToolRunContext,
): Promise<{ readonly root: string; readonly title: string }> {
  const session = sessionWorkspace(exec);
  const found = await sessionWorkspaceOf(ctx, session, sessionIdOf(exec));
  if (found === null) {
    throw new Error(
      `读不到当前会话的登记工作区（会话 cwd：${session ?? '(不知道)'}）。` +
        '先在左栏选择一个工作区；DIY 的模块、面板与调试都归属于该工作区',
    );
  }
  return found;
}

export interface KnownUnit {
  readonly unit: string;
  readonly name: string;
  readonly description: string;
  readonly dir: string;
  readonly installed: boolean;
}

function installedUnitsOf(ctx: DshHostContext): string[] {
  const supply = adaptersOf(ctx).supply.modules;
  return supply.installedRoster(supply.profileDirOf(ctx)).modules().map((row) => row.unit);
}

export function unitsOf(ctx: DshHostContext, root: string) {
  const installed = installedUnitsOf(ctx);
  const modules = modulesIn(root, installed);
  const here = new Set(modules.map((one) => one.unit));
  const onlyInstalled = installed
    .filter((unit) => !here.has(unit))
    .sort((left, right) => left.localeCompare(right))
    .map(
      (unit): KnownUnit => ({ unit, name: unit, description: '', dir: '', installed: true }),
    );
  return { installed, modules, units: [...modules, ...onlyInstalled] as readonly KnownUnit[] };
}

export function modulesOf(ctx: DshHostContext, root: string) {
  const installed = installedUnitsOf(ctx);
  return { installed, modules: modulesIn(root, installed) };
}

export function missingUnitText(scope: string, unit: string, names: readonly string[]): string {
  return `${scope}没有模块标识为「${unit}」的模块（现有：${names.join(', ') || '（空）'}）；换成现有的标识、切到它所在的工作区，或先用 workbench_diy_plan 创建。`;
}

export function unitRequiredText(names: readonly string[]): string {
  return `需要一个 unit（已安装的：${names.join(', ') || '（空）'}）`;
}

export function unitPickOf(pool: readonly string[], asked: string): string {
  return asked !== '' ? asked : pool.length === 1 ? (pool[0] ?? '') : '';
}

export function unitAmong(units: readonly KnownUnit[], raw: unknown): KnownUnit {
  const unit = asText(recordOf(raw)['unit']);
  const pool = units.map((one) => one.unit);
  const found = units.find((one) => one.unit === unit);
  if (found === undefined) {
    throw new Error(missingUnitText('当前会话', unit, pool));
  }
  return found;
}

export function unitOf(ctx: DshHostContext, root: string, raw: unknown) {
  const { modules } = modulesOf(ctx, root);
  const unit = asText(recordOf(raw)['unit']);
  const found = modules.find((one) => one.unit === unit);
  if (found === undefined) {
    throw new Error(missingUnitText('当前工作区', unit, modules.map((one) => one.unit)));
  }
  if (!insideRoot(root, found.dir)) {
    throw new Error(`这个模块不在当前工作区（${found.dir}）；只能安装 ${root} 之下的模块。`);
  }
  return found;
}
