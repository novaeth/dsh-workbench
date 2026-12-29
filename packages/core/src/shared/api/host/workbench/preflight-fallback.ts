import type { RouteTable, RuntimeCheck } from '@dsh-workbench/shared/host-internal';
import { createRuntimePreflight, preflightHandler } from '@dsh-workbench/shared/host-internal';

export interface PreflightFallbackInput {
  readonly check?: (() => Promise<RuntimeCheck>) | undefined;
  readonly label?: string | undefined;
  readonly log?: ((message: string) => void) | undefined;
}

export function ensurePreflightRoute(routes: RouteTable, input: PreflightFallbackInput): boolean {
  if (routes['preflight'] !== undefined) return false;
  const preflight = createRuntimePreflight({
    ...(input.check === undefined ? {} : { check: input.check }),
    ...(input.label === undefined ? {} : { label: input.label }),
    ...(input.log === undefined ? {} : { log: input.log }),
  });
  routes['preflight'] = preflightHandler(preflight);
  return true;
}
