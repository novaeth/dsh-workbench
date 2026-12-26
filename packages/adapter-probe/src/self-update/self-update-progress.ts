import { markerTransitionOf, readSelfUpdateMarkerFile, writeJsonFile } from '@dsh-workbench/shared/host';
import type { SelfUpdateProgress } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { SelfUpdateSteps } from './self-update-steps.js';

export function writeCommittedMarker(
  plan: SelfUpdateSteps,
  now: () => string,
  log: (message: string) => void,
): void {
  try {
    writeJsonFile(
      plan.markerPath,
      markerTransitionOf({
        kind: 'committed',
        marker: readSelfUpdateMarkerFile(plan.markerPath) ?? plan.marker,
        version: plan.version,
        at: now(),
      }),
    );
  } catch (error) {
    log(`状态文件没写成（${error instanceof Error ? error.message : String(error)}），换版本身已经生效`);
  }
}

export function writeSelfUpdateProgress(
  plan: SelfUpdateSteps,
  progress: SelfUpdateProgress,
  now: () => string,
  log: (message: string) => void,
): void {
  try {
    writeJsonFile(
      plan.markerPath,
      markerTransitionOf({
        kind: 'progress',
        marker: readSelfUpdateMarkerFile(plan.markerPath) ?? plan.marker,
        progress,
        at: now(),
      }),
    );
  } catch (error) {
    log(`进度没写成（${error instanceof Error ? error.message : String(error)}）`);
  }
}
