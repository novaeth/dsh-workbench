import { text as asText } from '@dsh-workbench/shared/host-internal';
export { asText };
import type { DshHostContext, DshToolDefinition, DshToolRunContext } from '@dsh-workbench/shared/host-internal';
import { adaptersOf, sessionIdOf, sessionWorkspace } from '@dsh-workbench/shared/host-internal';
import { modulesIn } from '@/shared/api/host/diy/diy-modules';
import { sessionWorkspaceOf } from '@/shared/api/host/workbench/workspace-root';
import type { BundleChange } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { PanelsService } from '../service';
import { failureDetailOf, verdictPhraseOf } from '../market-transaction/install-verdict';
import { textOutput } from '../tools/tool-output';

export function unitTool(options: {
  readonly name: string;
  readonly description: string;
  readonly unitHint: string;
  readonly required?: boolean | undefined;
  readonly extraProperties?: Readonly<Record<string, { readonly type: string; readonly description: string }>> | undefined;
  readonly run: (raw: unknown, exec: DshToolRunContext) => Promise<unknown>;
}): DshToolDefinition {
  return {
    name: options.name,
    description: options.description,
    parameters: {
      type: 'object',
      properties: {
        unit: { type: 'string', description: options.unitHint },
        ...(options.extraProperties ?? {}),
      },
      required: options.required === true ? ['unit'] : [],
      additionalProperties: false,
    },
    output: OUTPUT,
    async execute(raw: unknown, exec: DshToolRunContext) {
      return options.run(raw, exec);
    },
  };
}

export const OUTPUT = textOutput({
  workspace: { type: 'string' },
  modules: { type: 'array', items: { type: 'object', additionalProperties: true } },
  unit: { type: 'string' },
  path: { type: 'string' },
  install: { oneOf: [{ type: 'object', additionalProperties: true }, { type: 'string' }] },
  alreadyInstalled: { type: 'boolean' },
  panel: { type: 'object', additionalProperties: true },
});

export function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

export function asNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

export function plainJson<T>(value: T): T {
  return structuredClone(value) as T;
}

export function verdictOf(change: BundleChange): string {
  if (change.application === 'failed') {
    const tail = failureDetailOf(change);
    return `安装失败（${change.errorCode ?? 'failed'}）${tail === '' ? '' : `：${tail}`}`;
  }
  const phrase = verdictPhraseOf(change);
  return change.application === 'restart-required'
    ? `${phrase}（安装新模块、同名重装、替换已有包都会如此）`
    : phrase;
}

export function showOrReason(
  panels: PanelsService,
  unit: string,
  workspace: string | null,
): { readonly ok: boolean; readonly reason?: string } {
  try {
    panels.show(unit, workspace);
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
}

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
  const supply = adaptersOf(ctx).modules;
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

export function moduleDirsOf(root: string): readonly string[] {
  return modulesIn(root).map((one) => one.dir);
}

export function panelEntriesOf(panels: PanelsService, workspace: string | null) {
  try {
    return panels.list(workspace);
  } catch {
    return [];
  }
}
