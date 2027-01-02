import type {
  BundleChange,
  BundleSupplyPayload,
  BundleSupplyState,
} from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { MarketAddTaskPhase } from '../market-detail/market-add-task-types';
import { marketWriteResultOf, type MarketWriteKind } from '../market-write-result';

export type AddModuleOutcomeState =
  | 'installing'
  | 'settled'
  | 'partial'
  | 'failed'
  | 'cancelled'
  | 'overridden'
  | 'late';

export type AddTaskStatus = 'installing' | 'settled' | 'partial' | 'failed' | 'cancelled' | 'overridden';

export type AddModuleResultKind =
  | 'plugin'
  | 'failed'
  | 'cancelled'
  | 'overridden'
  | 'restart'
  | 'took-effect'
  | 'supply-failed'
  | 'quiet';

export type AddModuleToast = 'done' | 'failed' | 'partial' | 'viewDone' | 'viewPartial';

export interface AddModuleChange {
  readonly application: BundleChange['application'];
  readonly stage?: BundleChange['stage'] | undefined;
}

export interface AddModuleOutcomeSubject {
  readonly phase: MarketAddTaskPhase;
  readonly outcome: {
    readonly change: AddModuleChange;
    readonly supply: Pick<BundleSupplyPayload, 'state'>;
  } | null;
}

function writeKindOf(change: AddModuleChange, supplyState: BundleSupplyState | undefined): MarketWriteKind {
  return marketWriteResultOf(change, supplyState).kind;
}

export function addModuleOutcomeOf(subject: AddModuleOutcomeSubject): AddModuleOutcomeState {
  if (subject.phase === 'installing') return 'installing';
  if (subject.phase === 'failed') return 'failed';
  if (subject.outcome === null) return 'late';
  const kind = writeKindOf(subject.outcome.change, subject.outcome.supply.state);
  if (kind === 'partial' || kind === 'failed' || kind === 'cancelled' || kind === 'overridden') return kind;
  return 'settled';
}

export function addModuleStatusOf(subject: AddModuleOutcomeSubject): AddTaskStatus {
  const state = addModuleOutcomeOf(subject);
  return state === 'late' ? 'settled' : state;
}

export function addModuleResultKindOf(input: {
  readonly change: AddModuleChange;
  readonly supplyState: BundleSupplyState;
  readonly plugin: boolean;
}): AddModuleResultKind {
  if (input.plugin) return 'plugin';
  const kind = writeKindOf(input.change, input.supplyState);
  if (kind === 'effective') return 'took-effect';
  if (kind === 'written') return 'restart';
  if (kind === 'not-a-module') return 'quiet';
  if (kind === 'partial') return 'supply-failed';
  return kind;
}

export function addModuleToastOf(state: AddModuleOutcomeState, viewing: boolean): AddModuleToast | undefined {
  if (viewing) {
    if (state === 'partial') return 'viewPartial';
    if (state === 'settled' || state === 'late' || state === 'overridden') return 'viewDone';
    return undefined;
  }
  if (state === 'cancelled' || state === 'installing') return undefined;
  if (state === 'failed') return 'failed';
  if (state === 'partial') return 'partial';
  return 'done';
}

export interface AddModuleFlowFlags {
  readonly result: boolean;
  readonly installing: boolean;
  readonly failed: boolean;
  readonly partial: boolean;
  readonly overridden: boolean;
}

export function addModuleFlowFlagsOf(state: AddModuleOutcomeState): AddModuleFlowFlags {
  return {
    result: state !== 'installing',
    installing: state === 'installing',
    failed: state === 'failed',
    partial: state === 'partial',
    overridden: state === 'overridden',
  };
}
