import type { DshHostContext } from '@dsh-workbench/shared/host-internal/dsh';
import { hostLogOf } from '@dsh-workbench/shared/host-internal/text';

export {
  LOG_PREFIX,
  hostLogOf,
  logLineOf,
  type HostLog,
  type HostLogSink,
  type HostLogSource,
} from '@dsh-workbench/shared/host-internal/text';

export function warn(ctx: DshHostContext, message: string): void {
  hostLogOf(ctx).warn(message);
}
