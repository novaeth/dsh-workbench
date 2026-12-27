import type { MarketDecision, MarketLevel, MarketNotice } from '@dsh-workbench/shared';
import { MARKET_NOTICE_KEY } from '@dsh-workbench/shared';
import type { MarketState } from './market-row-types';
import type { SharedState } from './market-row-types';

export const MARKET_STATE_KEY: Readonly<Record<MarketState, string>> = {
  checking: 'panels.market.checking',
  installed: 'panels.market.installed',
  inactive: 'panels.market.notActive',
  unusable: 'panels.market.notUsable',
  broken: 'panels.market.broken',
  unsupported: 'panels.market.notUsable',
  outdated: 'panels.market.moduleOutdated',
  'needs-update': 'panels.market.needsUpdate',
  'older-on-disk': 'panels.market.olderOnDisk',
  'pending-restart': 'panels.market.pendingRestart',
  'pending-followup': 'panels.market.pendingFollowUp',
  missing: 'panels.market.missing',
  unchecked: 'panels.market.unchecked',
  unknown: 'panels.market.unchecked',
  blocked: 'panels.market.dshIncompatible',
};

export type MarketDot = 'ongoing' | 'done' | 'warning' | 'idle' | 'error';

export type MarketTone = 'neutral' | 'success' | 'warning' | 'danger';

const UNUSABLE: ReadonlySet<MarketState> = new Set<MarketState>([
  'unusable',
  'broken',
  'unsupported',
  'needs-update',
  'blocked',
]);

const ATTENTION: ReadonlySet<MarketState> = new Set<MarketState>([
  'inactive',
  'older-on-disk',
  'pending-restart',
  'pending-followup',
]);

export function levelOfState(state: MarketState, installedOnDisk = false): MarketLevel {
  if (state === 'installed' || state === 'outdated') return 'usable';
  if (UNUSABLE.has(state)) return 'unusable';
  if (state === 'missing') return installedOnDisk ? 'unusable' : 'absent';
  if (ATTENTION.has(state)) return 'attention';
  return 'unknown';
}

export function levelOfShared(state: SharedState): MarketLevel {
  if (state === 'installed') return 'usable';
  if (state === 'outdated' || state === 'unsatisfied') return 'attention';
  if (state === 'missing') return 'absent';
  return 'unknown';
}

const LEVEL_LOOK: Readonly<Record<MarketLevel, { readonly dot: MarketDot; readonly tone: MarketTone }>> = {
  usable: { dot: 'done', tone: 'success' },
  attention: { dot: 'warning', tone: 'warning' },
  unusable: { dot: 'error', tone: 'danger' },
  unknown: { dot: 'idle', tone: 'neutral' },
  absent: { dot: 'idle', tone: 'neutral' },
};

export function dotOfLevel(level: MarketLevel): MarketDot {
  return LEVEL_LOOK[level].dot;
}

export function dotTable<S extends string>(
  keys: readonly S[],
  dotOf: (state: S) => MarketDot,
): Readonly<Record<S, MarketDot>> {
  return Object.fromEntries(keys.map((state) => [state, dotOf(state)])) as Record<S, MarketDot>;
}

export function dotOfState(state: MarketState): MarketDot {
  return state === 'checking' ? 'ongoing' : dotOfLevel(levelOfState(state));
}

export function dotOfShared(state: SharedState): MarketDot {
  return state === 'checking' ? 'ongoing' : dotOfLevel(levelOfShared(state));
}

export function toneOfLevel(level: MarketLevel): MarketTone {
  return LEVEL_LOOK[level].tone;
}

export function toneOfDot(dot: MarketDot): MarketTone {
  switch (dot) {
    case 'done':
      return 'success';
    case 'warning':
      return 'warning';
    case 'error':
      return 'danger';
    case 'ongoing':
    case 'idle':
      return 'neutral';
  }
}

export function toneOfShared(state: SharedState): MarketTone {
  return toneOfLevel(levelOfShared(state));
}

export function noticeKeyOf(decision: MarketDecision): string | undefined {
  const first: MarketNotice | undefined = decision.notices[0];
  return first === undefined ? undefined : MARKET_NOTICE_KEY[first];
}
