import type { DshHostContext } from '@dsh-workbench/shared/host-internal';
import { WORKBENCH_SETTINGS_SERVICE, type WorkbenchSettingsStore } from './workbench-settings';

export type PrereleaseChannelsOf = () => readonly string[];

export function prereleaseChannelsOf(ctx: DshHostContext): PrereleaseChannelsOf {
  return () =>
    (ctx.get(WORKBENCH_SETTINGS_SERVICE) as WorkbenchSettingsStore | undefined)?.read().prereleaseChannels ??
    [];
}
