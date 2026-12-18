import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApiError, ApiResponse } from '@dsh-workbench/shared';
import { MARKET_FACT, MARKET_JOURNAL_FACT } from '@dsh-workbench/shared/contract/facts';
import type { MarketJournalSnapshot, MarketSnapshot } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { fetchMarketJournal, fetchMarketSnapshot } from '@/shared/hooks/data/market-queries';
import { useFactInvalidate, useFactRevision } from '@/shared/hooks/data/use-facts';
import type { ResourceState } from '@/shared/hooks/data/use-api-resource';

let sessionStartedAt: number | null = null;
let lastEpoch: string | null = null;
let lastRevision = -1;
let lastAccepted: MarketSnapshot | null = null;

export function marketSessionStartedAt(): number {
  return sessionStartedAt ?? Date.now();
}

const SNAPSHOT_TIMEOUT_MS = 120_000;
const SNAPSHOT_MAX_ATTEMPTS = 3;
const SNAPSHOT_RETRY_MS = 2_000;

function errorStateOf<T>(previous: ResourceState<T>, error: ApiError): ResourceState<T> {
  return {
    phase: 'error',
    error,
    ...(previous.value === undefined ? {} : { value: previous.value, stale: true }),
    ...(previous.at === undefined ? {} : { at: previous.at }),
  };
}

export function useMarketSnapshotRefresh(): () => void {
  const invalidate = useFactInvalidate();
  return useCallback(() => invalidate(MARKET_FACT), [invalidate]);
}

export function useMarketSnapshot(refreshToken: number): ResourceState<MarketSnapshot> {
  const revision = useFactRevision(MARKET_FACT);
  const [state, setState] = useState<ResourceState<MarketSnapshot>>({ phase: 'loading' });
  const [run, setRun] = useState(0);
  const attempts = useRef(0);
  const retryTimer = useRef<ReturnType<typeof globalThis.setTimeout> | null>(null);
  const latest = useRef<AbortController | null>(null);
  const queued = useRef(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (retryTimer.current !== null) globalThis.clearTimeout(retryTimer.current);
      retryTimer.current = null;
      latest.current?.abort();
    };
  }, []);

  useEffect(() => {
    const clearRetry = (): void => {
      if (retryTimer.current === null) return;
      globalThis.clearTimeout(retryTimer.current);
      retryTimer.current = null;
    };

    const scheduleRetry = (): void => {
      clearRetry();
      retryTimer.current = globalThis.setTimeout(() => {
        retryTimer.current = null;
        if (!alive.current) return;
        attempts.current += 1;
        setRun((current) => current + 1);
      }, SNAPSHOT_RETRY_MS);
    };

    clearRetry();
    if (latest.current !== null) {
      queued.current = true;
      return;
    }
    const controller = new AbortController();
    latest.current = controller;
    queued.current = false;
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
      if (queued.current) {
        queued.current = false;
        if (alive.current) setRun((current) => current + 1);
      }
    };

    const fail = (error: ApiError): void => {
      if (!alive.current) return;
      setState((previous) => errorStateOf(previous, error));
      if (attempts.current + 1 < SNAPSHOT_MAX_ATTEMPTS) scheduleRetry();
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
        attempts.current = 0;
        clearRetry();
        const value = response as unknown as MarketSnapshot;
        if (lastEpoch !== null && value.epoch === lastEpoch && value.revision < lastRevision) {
          const known = lastAccepted;
          if (known !== null) setState({ phase: 'ready', value: known, at: Date.now() });
          return;
        }
        if (lastEpoch !== value.epoch) {
          lastEpoch = value.epoch;
          lastRevision = value.revision;
        } else {
          lastRevision = Math.max(lastRevision, value.revision);
        }
        lastAccepted = value;
        sessionStartedAt ??= value.serverNow;
        setState({ phase: 'ready', value, at: Date.now() });
        return;
      }
      fail(response.error);
    };

    void read();
  }, [refreshToken, revision, run]);

  return state;
}

export function useMarketJournal(refreshToken: number): ResourceState<MarketJournalSnapshot> {
  const revision = useFactRevision(MARKET_JOURNAL_FACT);
  const [state, setState] = useState<ResourceState<MarketJournalSnapshot>>({ phase: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    let alive = true;
    const fail = (error: ApiError): void => {
      if (!alive) return;
      setState((previous) => errorStateOf(previous, error));
    };
    const read = async (): Promise<void> => {
      try {
        const response = await fetchMarketJournal(controller.signal);
        if (!alive) return;
        if (response.ok) {
          setState({ phase: 'ready', value: response as unknown as MarketJournalSnapshot, at: Date.now() });
          return;
        }
        fail(response.error);
      } catch (error) {
        if (!alive || controller.signal.aborted) return;
        fail({ code: 'network', message: error instanceof Error ? error.message : String(error) });
      }
    };
    void read();
    return () => {
      alive = false;
      controller.abort();
    };
  }, [refreshToken, revision]);

  return state;
}
