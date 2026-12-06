import { useEffect, useRef, useState } from 'react';
import { readText, writeText, type Translate } from '@dsh-workbench/shared';
import type { WorkbenchSelfUpdate } from '@/kernel/contract/bundle-install';

import type { MarketFailure } from './market-row-types';
import { targetIdOfId } from './market-display';
import { selfUpdateFailureCardOf } from './market-problem-card';
import { selfUpdateNote, selfUpdateStop } from './market-settle';
import type { Pending } from './market-view-text';

const TOLD_KEY = 'dsh-workbench.market.selfUpdate.told';

export const SELF_UPDATE_BUSY_POLL_MS = 3_000;

export function useSelfUpdateBusyRefresh(busy: boolean, onChanged: () => void): void {
  useEffect(() => {
    if (!busy) return undefined;
    const tick = window.setInterval(onChanged, SELF_UPDATE_BUSY_POLL_MS);
    return () => window.clearInterval(tick);
  }, [busy, onChanged]);
}

export function usePendingSettled(
  pending: Pending | null,
  terminalAt: ReadonlyMap<string, number>,
  setPending: (next: Pending | null) => void,
): void {
  useEffect(() => {
    if (pending === null) return;
    const since = pending.since;
    if (since === undefined) return;
    const latest = pending.id.startsWith('spec:')
      ? [...terminalAt.values()].filter((value) => value >= since).sort((a, b) => b - a)[0]
      : undefined;
    const targets = [pending.id, ...(pending.targets ?? [])].map(targetIdOfId);
    const at = targets
      .map((target) => terminalAt.get(target))
      .filter((value): value is number => value !== undefined && value >= since)
      .sort((a, b) => b - a)[0] ?? latest;
    if (at === undefined || at < since) return;
    setPending(null);
  }, [terminalAt, pending, setPending]);
}

export function useSelfUpdateTold(
  update: WorkbenchSelfUpdate | null | undefined,
  mark = false,
): string | undefined {
  const [seen] = useState<string | undefined>(() => readText(TOLD_KEY) ?? undefined);
  const marked = useRef<string | undefined>(seen);
  useEffect(() => {
    if (!mark) return;
    const at = update?.at;
    if (at === undefined || at === '') return;
    if (marked.current !== undefined && at <= marked.current) return;
    marked.current = at;
    writeText(TOLD_KEY, at);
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
  }, [stopKind, stopCause, stopFix, stopVersion, id, setPending, setFailed, t, selfUpdate]);

}
