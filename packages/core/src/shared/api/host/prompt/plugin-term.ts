import type { DshHostContext } from '@dsh-workbench/shared/host-internal';
import type { AdapterSet } from '@dsh-workbench/shared/host-internal';
import { WORKBENCH_ADAPTERS } from '@dsh-workbench/shared/host-internal';

const NEUTRAL_PLUGIN = '插件';

export function pluginTermOf(ctx: DshHostContext): string {
  const adapters = ctx.get(WORKBENCH_ADAPTERS, false) as AdapterSet | undefined;
  return adapters?.runtime.profile?.(ctx)?.terms.plugin.zh ?? NEUTRAL_PLUGIN;
}
