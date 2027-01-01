import type { DshHostContext } from '@dsh-workbench/shared/host-internal/dsh';
import type { FactLog, ToolUnit, UnitCall } from '@dsh-workbench/shared/host-internal/unit';
import { looseRecordOf } from '@dsh-workbench/shared/host-internal/guards';
import { PLUGIN_ID } from '@dsh-workbench/shared/host-internal/plugin';
import { wroteNow } from '@dsh-workbench/shared/host-internal/unit';
import { TOOL_NAMES_SERVICE, createToolNameLedger, type ToolNameLedger } from '@/kernel/host/tool-output-budget';
import { boundToolOutput } from '@/shared/api/host/tool/tool-output-policy';
import { providePort } from '@/kernel/host/host-ports';

export interface ToolResultEffectDeps {
  readonly toolNames: ToolNameLedger;
  readonly unitsOfTool: () => ReadonlyMap<string, ToolUnit>;
  readonly declaredFactsOf: (unit: string, call: UnitCall) => readonly string[] | undefined;
  readonly facts: FactLog;
  readonly factsOfUnit: (unit: string) => readonly string[];
}

export function provideToolNames(ctx: DshHostContext): ToolNameLedger {
  const names = createToolNameLedger();
  providePort(ctx, TOOL_NAMES_SERVICE, names);
  return names;
}

export function toolResultEffectsOf(ctx: DshHostContext, deps: ToolResultEffectDeps): () => void {
  const offFacts = ctx.on?.('tools/post-execute', (exec, result, next) => {
    const name = exec?.name === undefined ? undefined : String(exec.name);
      const tool = name === undefined ? undefined : deps.unitsOfTool().get(name);
      if (tool !== undefined && name !== undefined) {
        const call: UnitCall = { source: name, args: looseRecordOf(exec?.arguments), result };
        const declared = deps.declaredFactsOf(tool.unit, call);
        if (declared !== undefined) {
          if (declared.length > 0) deps.facts.bump(declared);
        } else if (tool.writes && wroteNow(result) !== false) {
          deps.facts.bump(deps.factsOfUnit(tool.unit));
        }
      }
      return next();
    });
  const offBudget = ctx.on?.('tools/post-execute', async (exec, result, next) => {
    const decision = await next();
    const name = exec?.name === undefined ? undefined : String(exec.name);
    if (name === undefined || !deps.toolNames.has(name) || decision.kind !== 'accept') return decision;
    if (Object.hasOwn(decision, 'value')) return decision;
    const bounded = await boundToolOutput(ctx, exec, decision.content ?? result.content);
    if (bounded === undefined) return decision;
    const replacement = { kind: 'accept' as const, content: bounded };
    return decision.additionalContexts === undefined
      ? replacement
      : { ...replacement, additionalContexts: decision.additionalContexts };
  });
  return () => {
    offFacts?.();
    offBudget?.();
  };
}

export function installToolResultEffects(ctx: DshHostContext, deps: ToolResultEffectDeps): void {
  ctx.effect(() => toolResultEffectsOf(ctx, deps), `${PLUGIN_ID}: 工具结果（事实归属 + 输出预算）`);
}
