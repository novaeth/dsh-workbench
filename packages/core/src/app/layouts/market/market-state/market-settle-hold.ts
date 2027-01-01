import { useEffect, useRef, useState } from 'react';
import { systemTimers, type IntervalTimerFns, type Translate } from '@dsh-workbench/shared';
import { rawKey } from '@/shared/hooks/runtime/browser-prefs';
import type { WorkbenchSelfUpdate } from '@dsh-workbench/shared/contract/protocol/bundle-install';

import type { MarketFailure } from '../market-rows/market-row-types';
import { selfUpdateFailureCardOf } from '../failure/market-problem-card';
import { selfUpdateNote, selfUpdateStop } from './market-settle';
import type { Pending } from '../market-rows/market-pending-rows';
import { releaseMarketActionRecords } from './market-action-runtime';

const TOLD_KEY = 'dsh-workbench.market.selfUpdate.told';
const toldKey = rawKey(TOLD_KEY);

export const SELF_UPDATE_BUSY_POLL_MS = 3_000;

export function useSelfUpdateBusyRefresh(
  busy: boolean,
  onChanged: () => void,
  timers: IntervalTimerFns = systemTimers,
): void {
  useEffect(() => {
    if (!busy) return undefined;
    const tick = timers.setInterval(onChanged, SELF_UPDATE_BUSY_POLL_MS);
    return () => timers.clearInterval(tick);
  }, [busy, onChanged, timers]);
}

export function useSelfUpdateTold(
  update: WorkbenchSelfUpdate | null | undefined,
  mark = false,
): string | undefined {
  const [seen] = useState<string | undefined>(() => toldKey.read() ?? undefined);
  const marked = useRef<string | undefined>(seen);
  useEffect(() => {
    if (!mark) return;
    const at = update?.at;
    if (at === undefined || at === '') return;
    if (marked.current !== undefined && at <= marked.current) return;
    marked.current = at;
    toldKey.write(at);
  }, [mark, update?.at]);
  return seen;
}

export function useSettleHold(input: {
  readonly pending: Pending | null;
  readonly t: Translate;
  readonly onChanged: () => void;
  readonly selfUpdate?: WorkbenchSelfUpdate | null | undefined;
  readonly setPending: (next: Pending | null) => void;
  readonly setFailed: (next: MarketFailure | null) => void;
}): void {
  const { pending, t, selfUpdate, setPending, setFailed } = input;
  const until = pending?.until;
  const id = pending?.id ?? '';
  const stopRef = useRef('');
  const stop = selfUpdateStop({ until, since: pending?.since, update: selfUpdate });
  const stopKind = stop?.kind;
  const stopCause = stop?.cause;
  const stopFix = stop?.fix;
  const stopVersion = stop?.version;

  useEffect(() => {
    if (stopKind === undefined) return;
    const key = `${stopKind}:${stopCause ?? ''}:${stopFix ?? ''}:${stopVersion ?? ''}:${id}`;
    if (stopRef.current === key) return;
    stopRef.current = key;
    const requestIds = pending?.requestIds ?? (pending?.requestId === undefined ? [] : [pending.requestId]);
    releaseMarketActionRecords(requestIds);
    setPending(null);
    const note = selfUpdateNote(
      {
        kind: stopKind,
        ...(stopCause === undefined ? {} : { cause: stopCause }),
        ...(stopFix === undefined ? {} : { fix: stopFix }),
        ...(stopVersion === undefined ? {} : { version: stopVersion }),
      },
      selfUpdate,
    );
    if (note === undefined) return;
    setFailed({
      id,
      message: t(note.key, note.params),
      card: selfUpdateFailureCardOf(t, selfUpdate?.tail ?? stopFix ?? ''),
      retry: 'update-workbench',
    });
  }, [stopKind, stopCause, stopFix, stopVersion, id, pending, setPending, setFailed, t, selfUpdate]);

}
