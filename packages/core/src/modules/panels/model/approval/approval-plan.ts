import type { ApprovalCall, ApprovalVerdict } from '@dsh-workbench/shared/host';
import { APPROVAL_HEADLINE_TITLE_LIMIT } from '@dsh-workbench/shared/contract/approval';
import { DIY_PLAN_TOOL } from '../../unit';
import { argsOf, askOf, pair } from './approval';
import { hasPlanContent } from '../flow/plan-draft';
import { planFlowProblemOf, planStepMismatchText, type Destination } from '../flow/plan-step';

export interface PlanFlowStep {
  readonly id: string;
  readonly title?: string | undefined;
}

export type PlanFlowStepOf = (session: string) => PlanFlowStep | null;

export type PlanFlowInputOf = (session: string) => Readonly<Record<string, unknown>>;

const PLAN_HEADLINE_PREFIX = '批准方案：';

function planAskVerdict(summary: string): ApprovalVerdict {
  const room = APPROVAL_HEADLINE_TITLE_LIMIT - [...PLAN_HEADLINE_PREFIX].length;
  const chars = [...summary];
  const short = chars.length > room ? `${chars.slice(0, room - 1).join('')}…` : summary;
  const title = pair(`${PLAN_HEADLINE_PREFIX}${short}`, `Approve plan: ${short}`);
  return askOf('diy plan: create or change a module once the user approves the plan', title, title);
}

export function confirmVerdictFor(
  call: ApprovalCall,
  flowStepOf?: PlanFlowStepOf,
  flowInputOf?: PlanFlowInputOf,
): ApprovalVerdict | undefined {
  if (call.name !== DIY_PLAN_TOOL) return undefined;
  const raw = argsOf(call);
  const summaryValue = raw['summary'];
  const summary = typeof summaryValue === 'string' ? summaryValue.trim() : '';
  if (summary === '' || !hasPlanContent(raw)) return { kind: 'allow' };
  const step = call.session === undefined || flowStepOf === undefined ? undefined : flowStepOf(call.session);
  if (step === undefined) return planAskVerdict(summary);
  const destination = (typeof raw['destination'] === 'string' ? raw['destination'].trim() : '') as Destination;
  const mismatch = planStepMismatchText(step, destination);
  if (mismatch !== undefined) return { kind: 'deny', reason: mismatch };
  const input = call.session === undefined || flowInputOf === undefined ? null : flowInputOf(call.session);
  const problem = planFlowProblemOf(input, destination, summary, raw['restart'] === true);
  if (problem !== undefined) return { kind: 'deny', reason: problem };
  return planAskVerdict(summary);
}
