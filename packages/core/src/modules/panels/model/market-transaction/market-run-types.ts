import type { PluginPlanStep } from '@dsh-workbench/shared/host-internal/base';
import type { ProgressAction, ProgressCategory, ProgressStage } from '@dsh-workbench/shared/contract/protocol/market-activity';

export interface ActionProgress {
  readonly planId?: string;
  readonly done: number;
  readonly total: number;
  readonly stage: ProgressStage;
  readonly category?: ProgressCategory;
  readonly action?: ProgressAction;
  readonly source?: string;
  readonly retryReason?: string;
  readonly retryDetail?: string;
  readonly retryCommand?: string;
}

export type ActionProgressReport = (progress: ActionProgress) => void;

export interface InstallRunOptions {
  readonly signal?: AbortSignal | undefined;
  readonly report?: ActionProgressReport | undefined;
  readonly source?: string | undefined;
}

export interface InstallRunner {
  run(line: string, optional?: boolean): Promise<void>;
  runAll(steps: readonly PluginPlanStep[], options?: InstallRunOptions): Promise<void>;
  outputOf(): string;
}
