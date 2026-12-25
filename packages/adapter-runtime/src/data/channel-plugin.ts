import { existsSync } from 'node:fs';
import { jsonAt } from '../cli/json-file.js';
import { join } from 'node:path';
import type { PluginPlanStep } from '@dsh-workbench/shared/host';
import { planLineOf } from '@dsh-workbench/shared/host';
import { userAdapterSiteDir } from '../foundation/paths.js';


export const CHANNEL_PLUGIN_SITE = 'workbench';

export function channelAdapterSiteDir(): string {
  return userAdapterSiteDir(CHANNEL_PLUGIN_SITE);
}

export interface ChannelPluginPlan {
  readonly dest: string;
  readonly version: string;
  readonly steps: readonly PluginPlanStep[];
  readonly line: string;
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function channelVersionOf(dir: string): string | undefined {
  const parsed = jsonAt(join(dir, 'opencli-plugin.json'));
  const version = textOf(parsed?.['version']);
  return version === '' ? undefined : version;
}

export function channelPluginPlan(options: {
  readonly channelDir: string;
}): ChannelPluginPlan | undefined {
  const version = channelVersionOf(options.channelDir);
  if (version === undefined) return undefined;
  const dest = channelAdapterSiteDir();
  const steps: PluginPlanStep[] = [
    { kind: 'copy', from: options.channelDir, to: dest },
    { kind: 'remove', path: join(dest, '__tests__') },
  ];
  return { dest, version, steps, line: planLineOf(steps) };
}

export function channelInstalledVersion(): string | undefined {
  return channelVersionOf(channelAdapterSiteDir());
}

export function channelSiteInstalled(): boolean {
  return existsSync(channelAdapterSiteDir());
}
