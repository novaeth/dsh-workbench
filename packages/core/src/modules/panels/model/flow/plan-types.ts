export type Destination = 'board' | 'headless' | 'tweak';

export interface PlanApproval {
  readonly object: string;
  readonly change: string;
  readonly target: string;
  readonly impact: string;
}
