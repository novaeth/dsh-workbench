import type { ApprovalCall, ApprovalVerdict } from '@dsh-workbench/shared/host';
import { APPROVAL_HEADLINE_TITLE_LIMIT } from '@dsh-workbench/shared/contract/approval';
import { DIY_PLAN_TOOL } from '../../unit';
import { argsOf, askOf, pair } from './approval';
import { planCallOf, type Destination } from '../flow/plan-call';
import type { PlanFlowInputOf, PlanFlowStepOf } from '../tools/tool-descriptor';

export type { PlanFlowInputOf, PlanFlowStep, PlanFlowStepOf } from '../tools/tool-descriptor';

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
  const destination = (typeof raw['destination'] === 'string' ? raw['destination'].trim() : '') as Destination;
  const step = call.session === undefined || flowStepOf === undefined ? null : flowStepOf(call.session);
  const input = call.session === undefined || flowInputOf === undefined ? null : flowInputOf(call.session);
  const decided = planCallOf({
    record: raw,
    flowStep: step,
    flowInput: input,
    restart: raw['restart'] === true,
    destination,
  });
  if (decided.kind === 'deny') return { kind: 'deny', reason: decided.reason };
  if (decided.kind === 'start') return { kind: 'allow' };
  return planAskVerdict(summary);
}
