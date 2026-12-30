import type { HostOs } from '@dsh-workbench/shared/contract/protocol/platform';
import { hostOsOf } from '@dsh-workbench/shared/host-internal/platform';

export interface ProbeContext {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly platform: HostOs;
}

export interface ProbeContextInput {
  readonly env?: Readonly<Record<string, string | undefined>> | undefined;
  readonly platform?: HostOs | undefined;
}

export function probeContextOf(input: ProbeContextInput = {}): ProbeContext {
  return {
    env: input.env ?? process.env,
    platform: input.platform ?? hostOsOf(),
  };
}

export function nodePlatformOf(platform: HostOs): NodeJS.Platform {
  return platform === 'other' ? 'linux' : platform;
}
