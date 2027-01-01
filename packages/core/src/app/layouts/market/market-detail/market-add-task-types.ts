import type {
  BundleChange,
  BundleInstalledPlugin,
  BundleModulePayload,
  BundleSupplyPayload,
} from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { InstallRoute } from '@dsh-workbench/shared/contract/protocol/market-index';
import type { MarketAddTaskFailure, MarketAddTaskLate } from './market-add-task-late';

export interface MarketAddTaskOutcome {
  readonly change: BundleChange;
  readonly module: BundleModulePayload;
  readonly supply: BundleSupplyPayload;
  readonly plugin?: BundleInstalledPlugin | undefined;
}

export type MarketAddTaskPhase = 'installing' | 'settled' | 'failed';

export interface MarketAddTask {
  readonly requestId: string;
  readonly spec: string;
  readonly name?: string | undefined;
  readonly registry?: string | undefined;
  readonly route?: InstallRoute | undefined;
  readonly pkg?: string | undefined;
  readonly phase: MarketAddTaskPhase;
  readonly since: number;
  readonly outcome: MarketAddTaskOutcome | null;
  readonly failure: MarketAddTaskFailure | null;
  readonly actionFailure: MarketAddTaskFailure | null;
  readonly late: MarketAddTaskLate | null;
}

export interface MarketAddTaskInput {
  readonly requestId: string;
  readonly spec: string;
  readonly name?: string | undefined;
  readonly registry?: string | undefined;
  readonly route?: InstallRoute | undefined;
  readonly pkg?: string | undefined;
  readonly doneText: string;
  readonly failedText: string;
  readonly viewDoneText?: string | undefined;
  readonly partialText?: string | undefined;
  readonly viewPartialText?: string | undefined;
}

export interface MarketAddTaskSeed {
  readonly requestId: string;
  readonly spec: string;
  readonly name?: string | undefined;
  readonly since: number;
  readonly registry?: string | undefined;
  readonly route?: InstallRoute | undefined;
  readonly pkg?: string | undefined;
  readonly texts?: MarketAddTaskTexts | undefined;
}

export interface MarketAddTaskTexts {
  readonly done: string;
  readonly failed: string;
  readonly viewDone: string;
  readonly partial: string;
  readonly viewPartial: string;
}

export interface MarketAddTaskLedger {
  begin(input: MarketAddTaskInput): boolean;
  settle(requestId: string, outcome: MarketAddTaskOutcome): void;
  fail(requestId: string, failure: MarketAddTaskFailure): void;
  actionFailure(requestId: string, failure: MarketAddTaskFailure | null): void;
  recoverSupply(requestId: string, supply: BundleSupplyPayload): void;
}

export function newAddTask(
  input: Pick<
    MarketAddTaskInput,
    'requestId' | 'spec' | 'name' | 'registry' | 'route' | 'pkg'
  >,
  since: number,
): MarketAddTask {
  const extra: { name?: string; registry?: string; route?: InstallRoute; pkg?: string } = {
    ...(input.name === undefined ? {} : { name: input.name }),
    ...(input.registry === undefined ? {} : { registry: input.registry }),
    ...(input.route === undefined ? {} : { route: input.route }),
    ...(input.pkg === undefined ? {} : { pkg: input.pkg }),
  };
  return {
    requestId: input.requestId,
    spec: input.spec,
    ...extra,
    phase: 'installing',
    since,
    outcome: null,
    failure: null,
    actionFailure: null,
    late: null,
  };
}
