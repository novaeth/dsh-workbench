import { useLayoutEffect } from 'react';

export interface RightbarTrackPresentation {
  readonly shown: boolean;
  readonly track: boolean;
  readonly fullscreen: boolean;
}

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
