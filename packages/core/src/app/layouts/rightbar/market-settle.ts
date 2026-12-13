import dayjs from 'dayjs';
import { hostLabel, hostRequirementParams } from '../host-requirement';
import type { WorkbenchSelfUpdate } from '@/kernel/contract/bundle-install';
import type { MarketNote, MarketRowAction } from './market-row-types';

export function swapUntil(
  action: string,
  application: string | undefined,
  latest: string | undefined,
): string | undefined {
  if (action !== 'update-workbench' || application !== 'restart-required') return undefined;
  return latest;
}

const READ_BACK_ACTIONS: ReadonlySet<MarketRowAction> = new Set<MarketRowAction>([
  'update',
  'update-bundle',
  'install-version',
  'update-dependency',
  'update-plugin',
]);

export const REMOVAL_ACTIONS: ReadonlySet<MarketRowAction> = new Set<MarketRowAction>([
  'remove-bundle',
  'uninstall',
  'uninstall-plugin',
]);

export function awaitsReadBack(
  action: MarketRowAction,
  application: string | undefined,
  version: string | undefined,
): boolean {
  if (application !== 'applied') return false;
  if (REMOVAL_ACTIONS.has(action)) return true;
  if (!READ_BACK_ACTIONS.has(action)) return false;
  return action === 'update-bundle' || action === 'install-version' ? version !== undefined : true;
}

export type SelfUpdateCause = NonNullable<WorkbenchSelfUpdate['reason']>;

export interface SelfUpdateStop {
  readonly kind: 'failed' | 'restored';
  readonly at?: string;
  readonly cause?: SelfUpdateCause;
  readonly fix?: string;
  readonly version?: string;
}

export interface SelfUpdateQueued {
  readonly kind: 'queued';
  readonly at?: string;
}

export interface SelfUpdateOk {
  readonly kind: 'ok';
  readonly at?: string;
}

export interface SelfUpdatePendingRestart {
  readonly kind: 'pending-restart';
  readonly at?: string;
  readonly version?: string;
}

export type SelfUpdateMark = SelfUpdateStop | SelfUpdateQueued | SelfUpdateOk | SelfUpdatePendingRestart;

function stopKindOf(state: WorkbenchSelfUpdate['state']): SelfUpdateStop['kind'] | undefined {
  return state === 'failed' || state === 'restored' ? state : undefined;
}

function tailLine(tail: string | undefined): string | undefined {
  if (tail === undefined) return undefined;
  const parts = tail
    .split(' / ')
    .map((part) => part.trim())
    .filter((part) => part !== '');
  const last = parts.at(-1);
  if (last === undefined) return undefined;
  return last.length <= 240 ? last : `${last.slice(0, 240)}…`;
}

function markOf(kind: SelfUpdateStop['kind'], update: WorkbenchSelfUpdate): SelfUpdateStop {
  const fix = update.state === 'failed' ? tailLine(update.tail) : undefined;
  return {
    kind,
    ...(update.at === undefined ? {} : { at: update.at }),
    ...(update.reason === undefined ? {} : { cause: update.reason }),
    ...(fix === undefined ? {} : { fix }),
    ...(update.version === undefined ? {} : { version: update.version }),
  };
}

export function selfUpdateStop(input: {
  readonly until: string | undefined;
  readonly since: number | undefined;
  readonly update: WorkbenchSelfUpdate | null | undefined;
}): SelfUpdateStop | undefined {
  const { until, since, update } = input;
  if (until === undefined || update === undefined || update === null) return undefined;
  const kind = stopKindOf(update.state);
  if (kind === undefined) return undefined;
  if (update.to !== until && update.version !== until) return undefined;
  if (since !== undefined && update.at !== undefined) {
    const at = dayjs(update.at).valueOf();
    if (Number.isFinite(at) && at < since - 5000) return undefined;
  }
  return markOf(kind, update);
}

export function selfUpdateMark(input: {
  readonly update: WorkbenchSelfUpdate | null | undefined;
  readonly toldAt: string | null | undefined;
}): SelfUpdateMark | undefined {
  const { update, toldAt } = input;
  if (update === undefined || update === null) return undefined;
  const at = update.at;
  if (update.state === 'queued') return { kind: 'queued', ...(at === undefined ? {} : { at }) };
  if (update.state === 'ok') return { kind: 'ok', ...(at === undefined ? {} : { at }) };
  if (update.state === 'pending-restart') {
    return {
      kind: 'pending-restart',
      ...(at === undefined ? {} : { at }),
      ...(update.version === undefined ? {} : { version: update.version }),
    };
  }
  const kind = stopKindOf(update.state);
  if (kind === undefined) return undefined;
  if (at !== undefined && toldAt !== undefined && toldAt !== null && at <= toldAt) return undefined;
  return markOf(kind, update);
}

export function selfUpdateNote(
  mark: SelfUpdateMark,
  update?: WorkbenchSelfUpdate | null | undefined,
): MarketNote | undefined {
  if (mark.kind === 'ok') return undefined;
  if (mark.kind === 'pending-restart') {
    return { key: 'panels.market.selfUpdatePendingRestart', params: { host: hostLabel() }, tone: 'plain' };
  }
  if (mark.kind === 'queued') {
    return { key: 'panels.market.selfUpdateQueued', params: { host: hostLabel() }, tone: 'plain' };
  }
  const params =
    mark.kind === 'failed' && update?.failure === 'incompatible'
      ? hostRequirementParams(update.requirements, update.runtimeVersion)
      : undefined;
  if (params !== undefined) {
    return { key: 'panels.market.selfUpdateNeedsHost', params, tone: 'alert' };
  }
  return { key: 'panels.market.selfUpdateRetry', params: {}, tone: 'alert' };
}

export function selfUpdateSwapping(update: WorkbenchSelfUpdate | null | undefined): boolean {
  return update !== undefined && update !== null && (update.state === 'queued' || update.state === 'running');
}
