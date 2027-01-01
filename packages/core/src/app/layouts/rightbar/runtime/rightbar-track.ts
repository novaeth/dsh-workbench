import { createLifetime } from '@/kernel/client/store-kit';

export interface RightbarTrackPresentation {
  readonly shown: boolean;
  readonly track: boolean;
  readonly fullscreen: boolean;
}

export interface RightbarTrackLayout {
  openRightbar(track: boolean, fullscreen: boolean): void;
  closeRightbar(): void;
  readonly panelInfo?: {
    subscribe(listener: () => void): () => void;
  };
}

export interface RightbarTrack {
  apply(presentation: RightbarTrackPresentation): void;
  release(): void;
  dispose(): void;
}

export function createRightbarTrack(layout: RightbarTrackLayout): RightbarTrack {
  let desired: RightbarTrackPresentation | null = null;
  let unsubscribe: (() => void) | undefined;
  let asserting = false;
  let notifications = 0;
  let scheduled = false;
  const lifetime = createLifetime();

  const schedule = (): void => {
    if (scheduled || lifetime.disposed) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      assert();
    });
  };

  const assert = (): void => {
    const target = desired;
    if (target === null || lifetime.disposed || asserting) return;
    asserting = true;
    notifications = 0;
    try {
      if (target.shown) layout.openRightbar(target.track, target.fullscreen);
      else layout.closeRightbar();
    } finally {
      asserting = false;
    }
    if (notifications > 1) schedule();
  };

  const watch = (): void => {
    if (unsubscribe !== undefined || lifetime.disposed) return;
    const panelInfo = layout.panelInfo;
    if (panelInfo === undefined) return;
    unsubscribe = panelInfo.subscribe(() => {
      if (asserting) {
        notifications += 1;
        return;
      }
      schedule();
    });
  };

  lifetime.onDispose(() => {
    desired = null;
    unsubscribe?.();
    unsubscribe = undefined;
  });
  return {
    apply(presentation) {
      if (lifetime.disposed) return;
      desired = presentation;
      watch();
      assert();
    },

    release() {
      desired = null;
    },

    dispose() {
      lifetime.dispose();
    },
  };
}

export function createPanelActiveSource(
  panelInfo: { getSnapshot(): { readonly activePanelId: unknown }; subscribe(listener: () => void): () => void } | undefined,
): { getSnapshot(): boolean; subscribe(listener: () => void): () => void } {
  return {
    getSnapshot: () => panelInfo !== undefined && panelInfo.getSnapshot().activePanelId !== null,
    subscribe: (listener) => panelInfo?.subscribe(listener) ?? (() => undefined),
  };
}
