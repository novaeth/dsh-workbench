import { marketSourceOf } from '@dsh-workbench/shared/host';
import type { ApprovalPolicy, RecordState } from '@dsh-workbench/shared/host';
import type { MarketSourcesStore } from '@/shared/api/host/market/market-sources-store';
import type { LongTaskRunsLookup } from '../tools/long-task-tools';
import type {
  MarketSourceLookup,
  PublishPreflightLookup,
  PublishPreviewAsk,
  PublishPreviewLookup,
} from './approval';
import type { PlanFlowInputOf, PlanFlowStepOf } from '../tools/tool-descriptor';
import type { PanelApprovalProbes } from './approval-prechecks';
import { compilePanelsApprovalPolicy } from '../tools/tool-descriptor';
import { panelsToolDescriptorsOf } from '../tools/panels-tool-descriptors';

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
      : (id) => marketSourceOf(marketSources.read(), id);
  return compilePanelsApprovalPolicy(panelsToolDescriptorsOf(), {
    ...(longTaskRuns === undefined ? {} : { longTaskRuns }),
    ...(recording === undefined ? {} : { recording }),
    ...(publishPreview === undefined ? {} : { publishPreview }),
    ...(publishPreflight === undefined ? {} : { publishPreflight }),
    ...(sourceOf === undefined ? {} : { marketSource: sourceOf }),
    ...(planStepOf === undefined ? {} : { planStepOf }),
    ...(planInputOf === undefined ? {} : { planInputOf }),
    ...(probes === undefined ? {} : { probes }),
  });
}
