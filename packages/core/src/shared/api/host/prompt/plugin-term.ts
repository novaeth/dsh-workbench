import type { DshHostContext } from '@dsh-workbench/shared/host-internal/dsh';
import { WORKBENCH_ADAPTERS } from '@dsh-workbench/shared/host-internal/adapters';
import { portOf } from '@/kernel/host/host-ports';

const NEUTRAL_PLUGIN = '插件';

export function pluginTermOf(ctx: DshHostContext): string {
  const adapters = portOf(ctx, WORKBENCH_ADAPTERS, false);
  return adapters?.runtime.profile?.(ctx)?.terms.plugin.zh ?? NEUTRAL_PLUGIN;
}
