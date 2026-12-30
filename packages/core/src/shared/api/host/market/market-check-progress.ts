import type { ProgressReport } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { now } from '@dsh-workbench/shared/host-internal/runtime';
import type { TrackSpec } from './market-journal';

export function checkProgressOf(part: 'modules' | 'plugins', done: number, total: number): ProgressReport {
  return { kind: 'targets', done, total, stage: 'check', part, at: now() };
}

export function checkTrackSpecOf(part: 'modules' | 'plugins', total: number): TrackSpec {
  return {
    purpose: 'check',
    scope: { mode: 'all' },
    progress: checkProgressOf(part, 0, total),
    failure: 'probe-error',
  };
}