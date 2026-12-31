import { useLayoutEffect } from 'react';
import type { RightbarTrackPresentation } from '../runtime/rightbar-track';

export type { RightbarTrackPresentation } from '../runtime/rightbar-track';

export function useRightbarPresentation(
  apply: (presentation: RightbarTrackPresentation) => void,
  release: () => void,
  presentation: RightbarTrackPresentation,
): void {
  const { shown, track, fullscreen } = presentation;
  useLayoutEffect(() => {
    apply({ shown, track, fullscreen });
    return () => {
      release();
    };
  }, [apply, release, shown, track, fullscreen]);
}
