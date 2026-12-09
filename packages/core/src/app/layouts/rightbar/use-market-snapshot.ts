import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApiError, ApiResponse } from '@dsh-workbench/shared';
import { MARKET_FACT } from '@dsh-workbench/shared/contract/facts';
import type { MarketSnapshot } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { fetchMarketSnapshot } from '@/shared/hooks/market-queries';
import { useFactInvalidate, useFactRevision } from '@/shared/hooks/use-facts';
import type { ResourceState } from '@/shared/hooks/use-api-resource';

let sessionStartedAt: number | null = null;
let lastEpoch: string | null = null;
let lastRevision = -1;

export function marketSessionStartedAt(): number {
  return sessionStartedAt ?? Date.now();
}

const SNAPSHOT_TIMEOUT_MS = 120_000;
const SNAPSHOT_MAX_ATTEMPTS = 3;
const SNAPSHOT_RETRY_MS = 2_000;

export function useMarketSnapshotRefresh(): () => void {
  const invalidate = useFactInvalidate();
  return useCallback(() => invalidate(MARKET_FACT), [invalidate]);
}

export function useMarketSnapshot(refreshToken: number): ResourceState<MarketSnapshot> {
  const revision = useFactRevision(MARKET_FACT);
  const [state, setState] = useState<ResourceState<MarketSnapshot>>({ phase: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const latest = useRef<AbortController | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      latest.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (latest.current !== null) return;
    const controller = new AbortController();
    latest.current = controller;
    const timer = globalThis.setTimeout(() => controller.abort(), SNAPSHOT_TIMEOUT_MS);
    setState((previous) => ({
      phase: 'loading',
      ...(previous.value === undefined ? {} : { value: previous.value }),
      ...(previous.at === undefined ? {} : { at: previous.at }),
      ...(previous.error === undefined ? {} : { error: previous.error, stale: true }),
    }));

    const finish = (): void => {
      globalThis.clearTimeout(timer);
      if (latest.current === controller) latest.current = null;
    };

    const fail = (error: ApiError): void => {
      if (!alive.current) return;
      setState((previous) => ({
        phase: 'error',
        error,
        ...(previous.value === undefined ? {} : { value: previous.value, stale: true }),
        ...(previous.at === undefined ? {} : { at: previous.at }),
      }));
      if (attempt + 1 < SNAPSHOT_MAX_ATTEMPTS) {
        globalThis.setTimeout(() => {
          if (alive.current) setAttempt((value) => value + 1);
        }, SNAPSHOT_RETRY_MS);
      }
    };

    const read = async (): Promise<void> => {
      let response: ApiResponse<MarketSnapshot>;
      try {
        response = await fetchMarketSnapshot(controller.signal);
      } catch (error) {
        finish();
        if (!alive.current) return;
        if (controller.signal.aborted) {
          fail({ code: 'timeout', message: error instanceof Error ? error.message : String(error) });
          return;
        }
        fail({ code: 'network', message: error instanceof Error ? error.message : String(error) });
        return;
      }
      finish();
      if (!alive.current) return;
      if (response.ok) {
        const value = response as unknown as MarketSnapshot;
        if (lastEpoch !== null && value.epoch === lastEpoch && value.revision < lastRevision) return;
        if (lastEpoch !== value.epoch) {
          lastEpoch = value.epoch;
          lastRevision = value.revision;
        } else {
          lastRevision = Math.max(lastRevision, value.revision);
        }
        sessionStartedAt ??= value.serverNow;
        setState({ phase: 'ready', value, at: Date.now() });
        return;
      }
      fail(response.error);
    };

    void read();
  }, [refreshToken, revision, attempt]);

  return state;
}
