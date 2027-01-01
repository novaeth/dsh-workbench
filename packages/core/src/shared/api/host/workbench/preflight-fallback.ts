import type { RuntimePreflightOptions } from '@dsh-workbench/shared/host-internal/adapters';
import type { RouteTable } from '@dsh-workbench/shared/host-internal/runtime';
import { createRuntimePreflight } from '@dsh-workbench/shared/host-internal/adapters';
import { preflightHandler } from '@dsh-workbench/shared/host-internal/runtime';

export type PreflightFallbackInput = RuntimePreflightOptions;

import { PREFLIGHT_ROUTE } from '@dsh-workbench/shared/contract/protocol/host-routes';

export function ensurePreflightRoute(routes: RouteTable, input: PreflightFallbackInput): boolean {
  if (routes[PREFLIGHT_ROUTE] !== undefined) return false;
  const preflight = createRuntimePreflight({
    ...(input.check === undefined ? {} : { check: input.check }),
    ...(input.label === undefined ? {} : { label: input.label }),
    ...(input.log === undefined ? {} : { log: input.log }),
  });
  routes[PREFLIGHT_ROUTE] = preflightHandler(preflight);
  return true;
}
