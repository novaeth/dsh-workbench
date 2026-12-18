import type { MarketActionPayload } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { InstallFailure } from '@dsh-workbench/shared';

export interface MarketAddTaskFailure {
  readonly message: string;
  readonly detail?: string | undefined;
  readonly installFailure?: InstallFailure | null | undefined;
  readonly pendingBuilds?: readonly string[] | undefined;
}

export interface MarketAddTaskLate {
  readonly version?: string | undefined;
  readonly application?: string | undefined;
}

export function lateOf(payload: MarketActionPayload): MarketAddTaskLate | null {
  const entry = payload.entry;
  if (entry === undefined) return null;
  const outcome = entry.outcome;
  const module = outcome === undefined || outcome.kind !== 'module' ? undefined : outcome;
  const version = entry.version ?? module?.version;
  const application = module?.application;
  if (version === undefined && application === undefined) return null;
  return {
    ...(version === undefined ? {} : { version }),
    ...(application === undefined ? {} : { application }),
  };
}

export function lateFailureOf(payload: MarketActionPayload): MarketAddTaskFailure {
  const entry = payload.entry;
  const message = entry?.failure ?? entry?.failureCode ?? '';
  return { message };
}