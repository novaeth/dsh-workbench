import { useLayoutEffect, type RefObject } from 'react';
import { publishBoardProbe, BOARD_PROBE_UNKNOWN } from './board-fact';

export function useBoardProbePublish(input: {
  readonly asideRef: RefObject<HTMLElement | null>;
  readonly boardWorkspace: string | null;
  readonly shown: boolean;
}): void {
  const { asideRef, boardWorkspace, shown } = input;
  useLayoutEffect(() => {
    const el = asideRef.current;
    const drawnNow = (): boolean => {
      if (el === null) return false;
      const style = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      return style.visibility !== 'hidden' && style.display !== 'none' && box.width > 0 && box.height > 0;
    };
    const publish = (): void => {
      publishBoardProbe({
        workbench: true,
        where: boardWorkspace ?? '',
        bar: true,
        board: boardWorkspace ?? '',
        open: shown,
        drawn: drawnNow(),
      });
    };
    publish();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(publish);
    if (observer !== null && el !== null) observer.observe(el);
    return () => {
      observer?.disconnect();
      publishBoardProbe(BOARD_PROBE_UNKNOWN);
    };
  }, [asideRef, boardWorkspace, shown]);
}
