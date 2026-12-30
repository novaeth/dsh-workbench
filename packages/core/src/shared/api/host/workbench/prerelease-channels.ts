import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import { portOf } from '@/kernel/host/host-ports';
import { WORKBENCH_SETTINGS_SERVICE } from './workbench-settings';

export type PrereleaseChannelsOf = () => readonly string[];

export function prereleaseChannelsOf(ctx: DshHostContext): PrereleaseChannelsOf {
  return () =>
    (portOf(ctx, WORKBENCH_SETTINGS_SERVICE)?.read().prereleaseChannels ?? []);
}
