import type { DiyFlowRuns } from '../model/flow/runs';
import { planCallOf } from '../model/flow/plan';

export function planStep(
  runs: DiyFlowRuns,
  session: string,
  input: Readonly<Record<string, unknown>>,
): ReturnType<ReturnType<typeof planCallOf>['apply']> {
  return planCallOf({ session, record: { ...input }, flow: runs }).apply(runs);
}
