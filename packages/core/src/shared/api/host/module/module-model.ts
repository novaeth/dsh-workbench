import type { DshDefaultModel, DshHostContext, DshLlm } from '@dsh-workbench/shared/host-internal/base';
import type { RouteTable } from '@dsh-workbench/shared/host-internal/runtime';
import type {
  WorkbenchModelChoice,
  WorkbenchModelGroup,
  WorkbenchModuleModelsSnapshot,
} from '@dsh-workbench/shared/contract/protocol/workbench-settings';
import { WORKBENCH_MODULE_MODELS_ROUTE } from '@dsh-workbench/shared/contract/protocol/workbench-settings';
import { portOf } from '@/kernel/host/host-ports';
import { WORKBENCH_SETTINGS_SERVICE } from '../workbench/workbench-settings';

function choiceOf(
  selection: ReturnType<DshDefaultModel['currentSelection']>,
): WorkbenchModelChoice | undefined {
  const provider = selection?.provider;
  const model = selection?.model;
  return typeof provider === 'string' && provider !== '' && typeof model === 'string' && model !== ''
    ? { provider, model }
    : undefined;
}

export function moduleModelOf(ctx: DshHostContext): WorkbenchModelChoice | undefined {
  const store = portOf(ctx, WORKBENCH_SETTINGS_SERVICE);
  return store?.read().moduleModel ?? undefined;
}

export function defaultModelOf(ctx: DshHostContext): WorkbenchModelChoice | undefined {
  const defaults = ctx.get('agentDefaultModel') as DshDefaultModel | undefined;
  if (defaults === undefined || typeof defaults.currentSelection !== 'function') return undefined;
  try {
    return choiceOf(defaults.currentSelection());
  } catch {
    return undefined;
  }
}

async function groupOf(llm: DshLlm, provider: ReturnType<DshLlm['listProviders']>[number]): Promise<WorkbenchModelGroup | undefined> {
  try {
    const models = await llm.listModels(provider.id);
    if (models.length === 0) return undefined;
    return {
      id: provider.id,
      name: provider.name,
      models: models.map((model) => ({ id: model.id, name: model.name })),
    };
  } catch {
    return undefined;
  }
}

export async function moduleModelCatalogOf(ctx: DshHostContext): Promise<WorkbenchModuleModelsSnapshot> {
  const llm: DshLlm | undefined = ctx.get('llm');
  const groups =
    llm === undefined
      ? []
      : (await Promise.all(llm.listProviders().map((provider) => groupOf(llm, provider)))).filter(
          (group): group is WorkbenchModelGroup => group !== undefined,
        );
  return { groups, default: defaultModelOf(ctx) ?? null };
}

export function mountModuleModels(options: { readonly ctx: DshHostContext; readonly routes: RouteTable }): void {
  options.routes[WORKBENCH_MODULE_MODELS_ROUTE] = async () => ({
    ok: true,
    ...(await moduleModelCatalogOf(options.ctx)),
  });
}
