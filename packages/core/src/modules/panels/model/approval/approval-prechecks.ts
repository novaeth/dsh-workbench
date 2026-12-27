import type { ApprovalCall } from '@dsh-workbench/shared/host';
import type { PanelApprovalProbes } from '../tools/tool-descriptor';
import { panelsToolDescriptorsOf } from '../tools/panels-tool-descriptors';

export type { PanelApprovalProbes } from '../tools/tool-descriptor';

export function approvalPrecheckOf(call: ApprovalCall, probes: PanelApprovalProbes): string | undefined {
  if (call.name === undefined) return undefined;
  const descriptor = panelsToolDescriptorsOf().find((one) => one.name === call.name);
  return descriptor?.precheck?.(call, { probes });
}