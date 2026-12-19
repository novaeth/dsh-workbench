import type {
  ApprovalCall,
  ApprovalPolicy,
  ApprovalVerdict,
  RecordState,
} from '@dsh-workbench/shared/host';
import type { MarketSourcesStore } from '@/shared/api/host/market/market-sources-store';
import { DIY_PLAN_TOOL, DIY_PUBLISH_TOOL, DIY_RECORD_PREPARE_TOOL, LONG_TASKS_STOP_TOOL } from '../../unit';
import type { LongTaskRunsLookup } from '../tools/long-task-tools';
import { recordRefusalText, recordStepRefusalText } from '../diy-record/diy-record-text';
import {
  approvalVerdict,
  publishVerdictFor,
  stopVerdictFor,
  type MarketSourceLookup,
  type PublishPreflightLookup,
  type PublishPreviewAsk,
  type PublishPreviewLookup,
} from './approval';
import { confirmVerdictFor, type PlanFlowInputOf, type PlanFlowStepOf } from './approval-plan';
import type { PanelApprovalProbes } from './approval-prechecks';

export const panelsApproval: ApprovalPolicy = (call) => approvalVerdict(call);

function recordHeldVerdict(
  call: ApprovalCall,
  recording: (() => RecordState | null) | undefined,
): ApprovalVerdict | undefined {
  if (call.name !== DIY_RECORD_PREPARE_TOOL || recording === undefined) return undefined;
  const held = recording();
  if (held === null) return undefined;
  if (held.phase === 'finished') return undefined;
  const code = held.sessionId === call.session ? 'already-held' : 'held-by-other';
  return { kind: 'deny', reason: recordRefusalText(code, held) };
}

function recordStepVerdict(
  call: ApprovalCall,
  planStepOf: PlanFlowStepOf | undefined,
): ApprovalVerdict | undefined {
  if (call.name !== DIY_RECORD_PREPARE_TOOL || planStepOf === undefined || call.session === undefined) return undefined;
  const step = planStepOf(call.session);
  if (step === null) return undefined;
  const refusal = recordStepRefusalText(step);
  return refusal === null ? undefined : { kind: 'deny', reason: refusal };
}

export function panelsApprovalFor(
  longTaskRuns?: LongTaskRunsLookup | undefined,
  recording?: (() => RecordState | null) | undefined,
  publishPreview?: ((ask: PublishPreviewAsk) => PublishPreviewLookup) | undefined,
  marketSources?: MarketSourcesStore | undefined,
  planStepOf?: PlanFlowStepOf | undefined,
  publishPreflight?: PublishPreflightLookup | undefined,
  probes?: PanelApprovalProbes | undefined,
  planInputOf?: PlanFlowInputOf | undefined,
): ApprovalPolicy {
  const sourceOf: MarketSourceLookup | undefined =
    marketSources === undefined
      ? undefined
      : (id) => {
          const payload = marketSources.read();
          const wanted = id === undefined || id === '' ? payload.selected : id;
          return wanted === null ? undefined : payload.sources.find((one) => one.id === wanted);
        };
  return (call) => {
    if (call.name === LONG_TASKS_STOP_TOOL) return stopVerdictFor(call, longTaskRuns);
    if (call.name === DIY_PLAN_TOOL) return confirmVerdictFor(call, planStepOf, planInputOf);
    if (call.name === DIY_PUBLISH_TOOL) return publishVerdictFor(call, publishPreview, publishPreflight);
    return (
      recordStepVerdict(call, planStepOf) ??
      recordHeldVerdict(call, recording) ??
      approvalVerdict(call, sourceOf, probes)
    );
  };
}
