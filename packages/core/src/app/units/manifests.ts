import { apiGet, factOfRoute } from '@dsh-workbench/shared';
import { UNIT_MANIFESTS_ROUTE, type UnitManifestsPayload } from '@dsh-workbench/shared/contract/protocol/unit-manifests';
import { subscribeFactRevision } from '@/shared/hooks/data/use-facts';
import { createUnitManifests, type UnitManifests, type UnitManifestsTimers } from '@/kernel/client/unit-manifests';

export const UNIT_MANIFEST_READ_TIMEOUT_MS = 15_000;

export interface UnitManifestLoaderOptions {
  readonly subscribeFacts?: (fact: string, listener: () => void) => () => void;
  readonly timeoutMs?: number;
  readonly timers?: UnitManifestsTimers | undefined;
}

function failureTextOf(response: unknown): string {
  const error = (response as { readonly error?: { readonly message?: unknown } } | null)?.error;
  const message = error?.message;
  return typeof message === 'string' && message !== ''
    ? message
    : '无法读取模块清单（宿主没有返回清单）';
}

function timeoutTextOf(timeoutMs: number): string {
  const span = timeoutMs >= 1000 ? `${Math.round(timeoutMs / 1000)} 秒` : `${timeoutMs} 毫秒`;
  return `读取模块清单超时：宿主在 ${span} 内没有返回清单`;
}

export function createUnitManifestsReader(
  options: UnitManifestLoaderOptions = {},
): UnitManifests {
  const subscribeFacts = options.subscribeFacts ?? subscribeFactRevision;
  return createUnitManifests({
    readManifests: (signal) => apiGet<UnitManifestsPayload>(UNIT_MANIFESTS_ROUTE, {}, { signal }),
    subscribe: (listener) => subscribeFacts(factOfRoute(UNIT_MANIFESTS_ROUTE), listener),
    timeoutMs: options.timeoutMs ?? UNIT_MANIFEST_READ_TIMEOUT_MS,
    failureText: failureTextOf,
    timeoutText: timeoutTextOf,
    ...(options.timers === undefined ? {} : { timers: options.timers }),
  });
}
