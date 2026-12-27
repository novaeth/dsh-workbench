import type { ApprovalCall } from '@dsh-workbench/shared/host';
import type { PanelApprovalProbes } from '../tools/tool-descriptor';
import { compilePanelsApprovalPolicy } from '../tools/tool-descriptor';
import { panelsToolDescriptorsOf } from '../tools/panels-tool-descriptors';

export type { PanelApprovalProbes } from '../tools/tool-descriptor';

export function approvalPrecheckOf(call: ApprovalCall, probes: PanelApprovalProbes): string | undefined {
  const verdict = compilePanelsApprovalPolicy(panelsToolDescriptorsOf(), { probes })(call);
  return verdict?.kind === 'deny' ? verdict.reason : undefined;
}