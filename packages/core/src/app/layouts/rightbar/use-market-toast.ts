import { useCallback, useRef } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import type { TerminalState } from './market-display';
import { claimToast, emptyToastState, toastKeyOf } from './market-toast';
import { usePendingSettled } from './market-settle-hold';
import type { Pending } from './market-view-text';
import { toastTextOf, workbenchToastKeyOf } from './market-view-text';

export function useMarketToast(input: {
  readonly pending: Pending | null;
  readonly terminal: ReadonlyMap<string, TerminalState>;
  readonly terminalAt: ReadonlyMap<string, number>;
  readonly setPending: (next: Pending | null) => void;
  readonly notify: ((message: string) => void) | undefined;
  readonly t: Translate;
  readonly selfUpdateState?: string | undefined;
}): void {
  const { pending, terminal, terminalAt, setPending, notify, t, selfUpdateState } = input;
  const toastState = useRef(emptyToastState());
  const notifySettled = useCallback(
    (settled: Pending): void => {
      if (notify === undefined) return;
      const claimed = claimToast(
        toastState.current,
        toastKeyOf(settled.id, settled.action, settled.since),
        toastTextOf(
          settled.action,
          settled.label,
          t,
          settled.batch,
          workbenchToastKeyOf(settled.action, selfUpdateState, settled.toastKey),
        ),
      );
      toastState.current = claimed.state;
      if (claimed.text !== undefined) notify(claimed.text);
    },
    [notify, t, selfUpdateState],
  );
  usePendingSettled(pending, terminal, terminalAt, setPending, notifySettled);
}
