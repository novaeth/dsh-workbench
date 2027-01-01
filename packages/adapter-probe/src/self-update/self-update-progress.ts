import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import { writeSelfUpdateMarker } from '@dsh-workbench/shared/host-internal/supply';
import type { SelfUpdateProgress } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { SelfUpdateSteps } from './self-update-steps.js';

export function writeCommittedMarker(
  plan: SelfUpdateSteps,
  now: () => string,
  log: (message: string) => void,
): void {
  try {
    writeSelfUpdateMarker(
      plan.markerPath,
      { kind: 'committed', version: plan.version, at: now() },
      plan.marker,
    );
  } catch (error) {
    log(`状态文件没写成（${messageOf(error)}），换版本身已经生效`);
  }
}

export function writeSelfUpdateProgress(
  plan: SelfUpdateSteps,
  progress: SelfUpdateProgress,
  now: () => string,
  log: (message: string) => void,
): void {
  try {
    writeSelfUpdateMarker(
      plan.markerPath,
      { kind: 'progress', progress, at: now() },
      plan.marker,
    );
  } catch (error) {
    log(`进度没写成（${messageOf(error)}）`);
  }
}
