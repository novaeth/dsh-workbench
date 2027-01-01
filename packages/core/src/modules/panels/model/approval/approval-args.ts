import type { ApprovalCall } from '@dsh-workbench/shared/host-internal/unit';

export function argsOf(call: ApprovalCall): Record<string, unknown> {
  const raw = call.arguments;
  return typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
}
