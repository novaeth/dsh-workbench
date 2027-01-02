import type { BundleChange, BundleSupplyPayload } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { MarketAddTaskPhase } from '../market-detail/market-add-task-types';
import { addModuleFlowFlagsOf, addModuleOutcomeOf } from './add-module-outcome';

export type AddModuleTaskPhase = MarketAddTaskPhase;

export type AddModuleResultAction = 'remove' | 'close' | 'approve' | 'changeRegistry' | 'retry' | 'retryDeps';

export interface AddModuleFlowInput {
  readonly taskPhase: AddModuleTaskPhase;
  readonly outcome: {
    readonly change: Pick<BundleChange, 'application' | 'pendingBuilds'>;
    readonly supply: Pick<BundleSupplyPayload, 'pendingBuilds' | 'state'>;
    readonly module?: { readonly pkg: string } | undefined;
  } | null;
  readonly failureText?: string | null | undefined;
  readonly failureBuilds?: readonly string[] | undefined;
}

export interface AddModuleFlowView {
  readonly result: boolean;
  readonly installing: boolean;
  readonly failed: boolean;
  readonly partial: boolean;
  readonly overridden: boolean;
  readonly notModule: boolean;
  readonly builds: readonly string[];
  readonly removePkg: string | undefined;
  readonly actions: readonly AddModuleResultAction[];
}

export function pendingBuildsOfOutcome(outcome: {
  readonly change?: Pick<BundleChange, 'pendingBuilds'>;
  readonly supply?: Pick<BundleSupplyPayload, 'pendingBuilds'>;
}): readonly string[] {
  return [...new Set([...(outcome.change?.pendingBuilds ?? []), ...(outcome.supply?.pendingBuilds ?? [])])];
}

export function addModuleBuildsOf(input: {
  readonly outcome?:
    | {
        readonly change: Pick<BundleChange, 'pendingBuilds'>;
        readonly supply: Pick<BundleSupplyPayload, 'pendingBuilds'>;
      }
    | null
    | undefined;
  readonly failureBuilds?: readonly string[] | undefined;
}): readonly string[] {
  const outcome = input.outcome ?? null;
  return [
    ...new Set([
      ...pendingBuildsOfOutcome({ ...(outcome === null ? {} : { change: outcome.change, supply: outcome.supply }) }),
      ...(input.failureBuilds ?? []),
    ]),
  ];
}

function resultActionsOf(input: {
  readonly result: boolean;
  readonly notModule: boolean;
  readonly builds: readonly string[];
  readonly failed: boolean;
  readonly partial: boolean;
}): AddModuleResultAction[] {
  if (!input.result) return [];
  const actions: AddModuleResultAction[] = [];
  if (input.notModule) actions.push('remove');
  actions.push('close');
  if (input.builds.length > 0) actions.push('approve');
  if (input.failed && input.builds.length === 0) actions.push('changeRegistry', 'retry');
  if (input.partial && input.builds.length === 0) actions.push('retryDeps');
  return actions;
}

export function addModuleFlowViewOf(input: AddModuleFlowInput): AddModuleFlowView {
  const state = addModuleOutcomeOf({ phase: input.taskPhase, outcome: input.outcome });
  const builds = addModuleBuildsOf({ outcome: input.outcome, failureBuilds: input.failureBuilds });
  const notModule = input.outcome?.supply.state === 'not-a-module';
  const flags = addModuleFlowFlagsOf(state);
  return {
    ...flags,
    notModule,
    builds,
    removePkg: input.outcome?.module?.pkg,
    actions: resultActionsOf({ ...flags, notModule, builds }),
  };
}
