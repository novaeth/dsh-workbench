import type { PluginPlanStep } from '@dsh-workbench/shared/host';
import type { ProgressStage } from '@dsh-workbench/shared/contract/protocol/market-activity';

export interface ActionProgress {
  readonly done: number;
  readonly total: number;
  readonly stage: ProgressStage;
}

export type ActionProgressReport = (progress: ActionProgress) => void;

export interface InstallRunOptions {
  readonly signal?: AbortSignal | undefined;
  readonly report?: ActionProgressReport | undefined;
}

export interface InstallRunner {
  run(line: string, optional?: boolean): Promise<void>;
  runAll(steps: readonly PluginPlanStep[], options?: InstallRunOptions): Promise<void>;
  outputOf(): string;
}
