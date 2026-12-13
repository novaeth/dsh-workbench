import { readJsonObject, writeJsonFile } from '@dsh-workbench/shared/host';
import type { SelfUpdateProgress } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { SelfUpdateSteps } from './self-update-steps.js';

export function writeCommittedMarker(
  plan: SelfUpdateSteps,
  now: () => string,
  log: (message: string) => void,
): void {
  try {
    writeJsonFile(plan.markerPath, {
      ...plan.marker,
      state: 'pending-restart',
      version: plan.version,
      at: now(),
      phase: 'committed',
      committed: true,
    });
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
  const base = readJsonObject(plan.markerPath) ?? plan.marker;
  try {
    writeJsonFile(plan.markerPath, { ...base, progress, at: now() });
  } catch (error) {
    log(`进度没写成（${error instanceof Error ? error.message : String(error)}）`);
  }
}
