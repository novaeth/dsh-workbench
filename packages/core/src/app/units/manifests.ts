import { apiGet, factOfRoute } from '@dsh-workbench/shared';
import { UNIT_MANIFESTS_ROUTE, type UnitManifestsPayload } from '@dsh-workbench/shared/contract/protocol/unit-manifests';
import { subscribeFactRevision } from '@/shared/hooks/data/use-facts';
import type { ClientUnitRegistry } from '@/kernel/client/registry';

export const UNIT_MANIFEST_READ_TIMEOUT_MS = 15_000;

export interface UnitManifestLoaderOptions {
  readonly subscribeFacts?: (fact: string, listener: () => void) => () => void;
  readonly timeoutMs?: number;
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

export function createUnitManifestLoader(
  options: UnitManifestLoaderOptions = {},
): (registry: ClientUnitRegistry) => void {
  let inFlight = false;
  let queued = false;
  let watching = false;
  const subscribeFacts = options.subscribeFacts ?? subscribeFactRevision;
  const timeoutMs = options.timeoutMs ?? UNIT_MANIFEST_READ_TIMEOUT_MS;

  const load = async (registry: ClientUnitRegistry): Promise<void> => {
    if (inFlight) {
      queued = true;
      return;
    }
    inFlight = true;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timedOut = new Promise<'timeout'>((resolve) => {
        timer = setTimeout(() => resolve('timeout'), timeoutMs);
      });
      const outcome = await Promise.race([
        apiGet<UnitManifestsPayload>(UNIT_MANIFESTS_ROUTE, {}, { signal: controller.signal }),
        timedOut,
      ]);
      if (outcome === 'timeout') {
        controller.abort();
        registry.setManifestReadProblem({ kind: 'timeout', message: timeoutTextOf(timeoutMs) });
        return;
      }
      if (outcome?.ok === true && Array.isArray(outcome.manifests)) {
        registry.setManifests(
          outcome.manifests,
          Array.isArray(outcome.installable) ? outcome.installable : undefined,
        );
        registry.setManifestReadProblem(null);
      } else {
        registry.setManifestReadProblem({ kind: 'error', message: failureTextOf(outcome) });
      }
    } catch (error) {
      registry.setManifestReadProblem({
        kind: 'error',
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      inFlight = false;
      if (queued) {
        queued = false;
        void load(registry);
      }
    }
  };

  return (registry) => {
    if (!watching) {
      watching = true;
      subscribeFacts(factOfRoute(UNIT_MANIFESTS_ROUTE), () => {
        void load(registry);
      });
    }
    void load(registry);
  };
}
