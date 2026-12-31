import { useCallback, useEffect, useRef } from 'react';
import { useCopyFlash } from '@dsh-workbench/shared';

import { watchLoginReturn } from '../runtime/login-return';

export interface ExternalActions {
  readonly copied: string | null;
  readonly open: (url: string) => void;
  readonly copy: (text: string) => void;
}

export function useExternalActions(onReturn: () => void): ExternalActions {
  const { copied, copy: flashCopy } = useCopyFlash();
  const returnRef = useRef(onReturn);
  const watch = useRef<(() => void) | null>(null);
  useEffect(() => {
    returnRef.current = onReturn;
  }, [onReturn]);
  useEffect(
    () => () => {
      watch.current?.();
      watch.current = null;
    },
    [],
  );
  const open = useCallback((url: string): void => {
    watch.current?.();
    if (typeof window !== 'undefined') window.open(url, '_blank', 'noopener');
    watch.current = watchLoginReturn({ onRetry: () => returnRef.current() });
  }, []);
  const copy = useCallback(
    (text: string): void => {
      flashCopy(text, text);
    },
    [flashCopy],
  );
  return { copied, open, copy };
}
