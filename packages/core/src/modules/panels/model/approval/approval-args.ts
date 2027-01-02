import type { ApprovalCall } from '@dsh-workbench/shared/host-internal/unit';
import { looseRecordOf } from '@dsh-workbench/shared/host-internal/guards';

export function argsOf(call: ApprovalCall): Record<string, unknown> {
  const raw = call.arguments;
  return looseRecordOf(raw);
}
