import type { PreflightStep, PreflightStepId } from '@dsh-workbench/shared/host-internal/supply';
import { pendingStep } from './preflight-steps.js';

export interface PreflightStepPresence {
  readonly toolchain: boolean;
  readonly runtime: boolean;
  readonly runtimeLabel?: string | undefined;
  readonly host: boolean;
  readonly cli: boolean;
  readonly bridge: boolean;
  readonly diy: boolean;
  readonly warm: boolean;
}

const STEP_ORDER: readonly PreflightStepId[] = ['toolchain', 'runtime', 'host', 'cli', 'bridge', 'diy', 'warm'];

export function preflightStepOrder(): readonly PreflightStepId[] {
  return STEP_ORDER;
}

export function preflightStepsOf(presence: PreflightStepPresence): PreflightStep[] {
  return STEP_ORDER.filter((id) => presence[id]).map((id) =>
    id === 'runtime' ? pendingStep(id, presence.runtimeLabel) : pendingStep(id),
  );
}

export function preflightSkipOf(from: PreflightStepId | undefined): (id: PreflightStepId) => boolean {
  const at = from === undefined ? -1 : STEP_ORDER.indexOf(from);
  return (id) => {
    if (at < 0) return false;
    const index = STEP_ORDER.indexOf(id);
    return index >= 0 && index < at;
  };
}

export function patchPreflightStep(
  steps: readonly PreflightStep[],
  id: PreflightStepId,
  patch: Partial<PreflightStep>,
): PreflightStep[] {
  return steps.map((item) => (item.id === id ? { ...item, ...patch } : item));
}
