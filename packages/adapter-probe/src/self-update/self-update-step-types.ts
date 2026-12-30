import type { ProcessHost } from '@dsh-workbench/shared/host-internal/seam';
import type { SelfUpdateFailure } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { VersionLink } from './version/version-dir.js';
import type { VersionEntryProbe } from './version/version-gate.js';
import type { SelfUpdateStep, SelfUpdateSteps } from './self-update-steps.js';

export interface SelfUpdateRunDeps {
  readonly processes: ProcessHost;
  readonly now?: (() => string) | undefined;
  readonly sleep?: ((ms: number) => Promise<void>) | undefined;
  readonly flip?: ((links: readonly VersionLink[]) => void) | undefined;
  readonly entryProbe?: VersionEntryProbe | undefined;
  readonly inUseWaitMs?: number | undefined;
  readonly diag?: import('@dsh-workbench/shared/host-internal/runtime').DiagRecorder | undefined;
  readonly inUsePollMs?: number | undefined;
  readonly log?: ((message: string) => void) | undefined;
}

export interface SelfUpdateRunResult {
  readonly ok: boolean;
  readonly state: 'ok' | 'pending' | 'failed';
  readonly detail: string;
  readonly ran: readonly string[];
  readonly failure?: SelfUpdateFailure | undefined;
  readonly requirements?: Readonly<Record<string, string>> | undefined;
  readonly runtimeVersion?: string | undefined;
}

export interface StepOutcome {
  readonly ok: boolean;
  readonly detail: string;
  readonly marks?: 'flip' | undefined;
  readonly committed?: true | undefined;
  readonly state?: SelfUpdateRunResult['state'] | undefined;
  readonly failure?: SelfUpdateFailure | undefined;
  readonly requirements?: Readonly<Record<string, string>> | undefined;
  readonly runtimeVersion?: string | undefined;
}

export interface SelfUpdateStepContext {
  readonly plan: SelfUpdateSteps;
  readonly deps: SelfUpdateRunDeps;
  readonly now: () => string;
  readonly log: (message: string) => void;
  readonly flippedAt: string;
}

export interface StepRunner<K extends SelfUpdateStep['kind']> {
  apply(step: Extract<SelfUpdateStep, { kind: K }>, ctx: SelfUpdateStepContext): Promise<StepOutcome>;
}
