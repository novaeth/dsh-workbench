import type { BundleChange, BundleSupplyPayload } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { AddModulePhase } from './add-module-session-types';
import { marketWriteResultOf } from '../market-write-result';

export type AddModuleTaskPhase = 'installing' | 'settled' | 'failed';

export type AddModuleResultAction = 'remove' | 'close' | 'approve' | 'changeRegistry' | 'retry' | 'retryDeps';

export interface AddModuleFlowInput {
  readonly phase?: AddModulePhase | undefined;
  readonly taskPhase?: AddModuleTaskPhase | undefined;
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

export function addModuleFlowViewOf(input: AddModuleFlowInput): AddModuleFlowView {
  const installing = input.phase === 'installing' || input.taskPhase === 'installing';
  const write = input.outcome === null ? null : marketWriteResultOf(input.outcome.change, input.outcome.supply.state);
  const result =
    input.taskPhase === undefined
      ? input.phase === 'result'
      : input.taskPhase === 'settled' || input.taskPhase === 'failed';
  const failed =
    input.taskPhase === undefined
      ? result && (input.outcome === null || write?.kind === 'failed')
      : result &&
        (input.taskPhase === 'failed' ||
          input.outcome === null ||
          write?.kind === 'failed');
  const overridden = result && write?.kind === 'overridden';
  const partial = result && !failed && write?.kind === 'partial';
  const builds = addModuleBuildsOf({ outcome: input.outcome, failureBuilds: input.failureBuilds });
  const notModule = input.outcome?.supply.state === 'not-a-module';
  const removePkg = input.outcome?.module?.pkg;
  const actions: AddModuleResultAction[] = [];
  if (result) {
    if (notModule) actions.push('remove');
    actions.push('close');
    if (builds.length > 0) actions.push('approve');
    if (failed && builds.length === 0) actions.push('changeRegistry', 'retry');
    if (partial && builds.length === 0) actions.push('retryDeps');
  }
  return {
    result,
    installing,
    failed,
    partial,
    overridden,
    notModule,
    builds,
    removePkg,
    actions,
  };
}
