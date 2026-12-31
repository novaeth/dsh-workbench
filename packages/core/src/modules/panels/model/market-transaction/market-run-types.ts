import type { PluginPlanStep } from '@dsh-workbench/shared/host-internal/base';
import type { ProgressStep } from '@dsh-workbench/shared/contract/protocol/market-activity';

export type ActionProgress = ProgressStep;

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
