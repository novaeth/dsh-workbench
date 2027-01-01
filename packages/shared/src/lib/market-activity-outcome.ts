import {
  TERMINAL_STATUSES,
  type ActivityKind,
  type ActivityOutcome,
  type ActivityStatus,
} from '../contract/protocol/market-activity.js';
import { targetBodyOfKind, targetKindOf } from './market-shared-target.js';
import { installSpecPackageOf } from './install-spec-source.js';

export interface ActivityOutcomeFacts {
  readonly target: string;
  readonly result?: 'installed' | 'removed' | undefined;
  readonly status?: ActivityStatus | undefined;
  readonly kind?: ActivityKind | undefined;
  readonly action?: string | undefined;
  readonly unit?: string | undefined;
  readonly version?: string | undefined;
}

export function isTerminalActivityStatus(status: string): boolean {
  return TERMINAL_STATUSES.has(status as ActivityStatus);
}

function kindOf(input: ActivityOutcomeFacts): ActivityKind | undefined {
  if (input.kind !== undefined) return input.kind;
  if (input.action === 'migrate-workbench') return 'migrating';
  if (input.action === 'dismiss-followup') return 'dismissing';
  return undefined;
}

function packageNameOfSpec(spec: string): string {
  return installSpecPackageOf(spec) ?? spec;
}

export function activityOutcomeOf(input: ActivityOutcomeFacts): ActivityOutcome | undefined {
  const kind = kindOf(input);
  const terminal = input.status === undefined ? true : isTerminalActivityStatus(input.status);
  if (!terminal && kind !== 'migrating' && kind !== 'dismissing') return undefined;
  if (kind === 'migrating') return { kind: 'migrate' };
  if (kind === 'dismissing') return { kind: 'dismiss' };
  const targetKind = targetKindOf(input.target);
  const body = targetBodyOfKind(input.target, targetKind);
  if (body === undefined) return undefined;
  if (targetKind === 'workbench') {
    if (body !== 'self' || input.status !== 'succeeded') return undefined;
    return {
      kind: 'workbench',
      state: 'ok',
      ...(input.version === undefined ? {} : { version: input.version }),
    };
  }
  if (input.result === undefined) return undefined;
  const state = input.result === 'removed' ? 'removed' : 'installed';
  if (targetKind === 'unit') {
    return {
      kind: 'module',
      unit: input.unit ?? body,
      state,
      ...(input.version === undefined ? {} : { version: input.version }),
    };
  }
  if (targetKind === 'plugin') return { kind: 'plugin', pkg: body, state };
  if (targetKind === 'shared') return { kind: 'dependency', id: body, state: 'installed' };
  if (targetKind === 'spec') return { kind: 'package', pkg: packageNameOfSpec(body), state };
  return undefined;
}
