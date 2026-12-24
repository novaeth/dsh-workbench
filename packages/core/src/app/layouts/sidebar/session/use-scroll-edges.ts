import { useEffect, useState } from 'react';
import { scrollEdgesOf, type ScrollEdges } from '@/modules/sessions';

const REST_EDGES: ScrollEdges = { canScrollUp: false, canScrollDown: false };

export function useScrollEdges(
  list: { readonly current: HTMLElement | null },
  rows: readonly unknown[],
): ScrollEdges {
  const [edges, setEdges] = useState<ScrollEdges>(REST_EDGES);
  useEffect(() => {
    const element = list.current;
    if (element === null) return;
    const sync = (): void => {
      const next = scrollEdgesOf(element);
      setEdges((current) =>
        current.canScrollUp === next.canScrollUp && current.canScrollDown === next.canScrollDown
          ? current
          : next,
      );
    };
    sync();
    element.addEventListener('scroll', sync, { passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(sync);
    observer?.observe(element);
    return () => {
      element.removeEventListener('scroll', sync);
      observer?.disconnect();
    };
  }, [list, rows]);
  return edges;
}
