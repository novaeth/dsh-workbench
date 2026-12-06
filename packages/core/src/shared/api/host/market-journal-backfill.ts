import type {
  ActivityEntry,
  ActivityFailureCode,
  ActivityKind,
  ActivityOutcome,
  LandingKind,
  MarketActionVerb,
  MarketTargetId,
} from '@dsh-workbench/shared/contract/protocol/market-activity';

export interface ActivitySettlement {
  readonly outcome: ActivityOutcome;
  readonly kind?: ActivityKind;
  readonly landing?: LandingKind;
  readonly target?: MarketTargetId;
  readonly terminal?: boolean;
}

const LEGACY_VERB: Readonly<Partial<Record<ActivityKind, MarketActionVerb>>> = {
  installing: 'install',
  'installing-deps': 'install-deps',
  updating: 'update',
  'updating-deps': 'update-deps',
  removing: 'remove',
  migrating: 'migrate-workbench',
  dismissing: 'dismiss-followup',
};

function legacyOutcomeOf(entry: ActivityEntry): ActivityOutcome | undefined {
  const target = entry.target;
  const terminal =
    entry.status === 'succeeded' ||
    entry.status === 'failed' ||
    entry.status === 'cancelled' ||
    entry.status === 'overridden';
  if (!terminal && entry.kind !== 'migrating' && entry.kind !== 'dismissing') return undefined;
  const state = entry.result === 'removed' ? 'removed' : entry.result === 'installed' ? 'installed' : undefined;
  if (entry.kind === 'migrating') return { kind: 'migrate' };
  if (entry.kind === 'dismissing') return { kind: 'dismiss' };
  if (target === 'workbench:self') {
    if (entry.status !== 'succeeded') return undefined;
    return {
      kind: 'workbench',
      state: 'ok',
      ...(entry.version === undefined ? {} : { version: entry.version }),
    };
  }
  if (state === undefined) return undefined;
  if (target.startsWith('unit:')) {
    const unit = target.slice('unit:'.length);
    return {
      kind: 'module',
      unit,
      ...(entry.version === undefined ? {} : { version: entry.version }),
      state,
    };
  }
  if (target.startsWith('plugin:')) {
    const pkg = target.slice('plugin:'.length);
    return { kind: 'plugin', pkg, state };
  }
  if (target.startsWith('shared:bin:')) {
    return { kind: 'dependency', id: target.slice('shared:'.length), state: 'installed' };
  }
  if (target.startsWith('shared:')) {
    return { kind: 'dependency', id: target.slice('shared:'.length), state: 'installed' };
  }
  if (target.startsWith('spec:')) {
    const spec = target.slice('spec:'.length);
    const at = spec.lastIndexOf('@');
    const pkg = at > spec.lastIndexOf('/') ? spec.slice(0, at) : spec;
    return { kind: 'package', pkg, state };
  }
  return undefined;
}

export function backfillEntry(entry: ActivityEntry): ActivityEntry {
  const verb = entry.verb ?? LEGACY_VERB[entry.kind];
  const outcome = entry.outcome ?? legacyOutcomeOf(entry);
  const failureCode: ActivityFailureCode | undefined =
    entry.failureCode ?? (entry.status === 'failed' && entry.failure !== undefined ? 'write-failed' : undefined);
  return {
    ...entry,
    ...(verb === undefined ? {} : { verb }),
    ...(outcome === undefined ? {} : { outcome }),
    ...(failureCode === undefined ? {} : { failureCode }),
  };
}

export function resultOf(outcome: ActivityOutcome | undefined): 'installed' | 'removed' | undefined {
  if (outcome === undefined) return undefined;
  if (outcome.kind === 'module') return outcome.state === 'removed' ? 'removed' : 'installed';
  if (outcome.kind === 'plugin') return outcome.state === 'removed' || outcome.state === 'kept' ? 'removed' : 'installed';
  if (outcome.kind === 'package') return outcome.state === 'removed' ? 'removed' : 'installed';
  if (outcome.kind === 'dependency') return 'installed';
  if (outcome.kind === 'workbench') return 'installed';
  return undefined;
}
