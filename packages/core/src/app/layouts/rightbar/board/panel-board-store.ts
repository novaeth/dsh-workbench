import type { PanelsPayload } from '@dsh-workbench/shared/contract/protocol/panels';

export type PanelBoardView = Omit<PanelsPayload, 'ok'>;

export interface PanelBoardRead {
  readonly board: PanelBoardView | null;
  readonly failed: boolean;
  readonly detail: string | null;
  readonly code: string | null;
  readonly stale: boolean;
}

export interface PanelBoardStoreInput {
  readonly refreshToken: number;
  readonly workspace: string | null;
  readonly active: boolean;
}

export interface PanelBoardReadResponse {
  readonly ok: boolean;
  readonly units?: unknown;
  readonly plugins?: unknown;
  readonly defaults?: unknown;
  readonly own?: unknown;
  readonly changed?: unknown;
  readonly error?: { readonly message: string; readonly code?: string | null };
}

export interface PanelBoardStoreDeps {
  readonly read: (workspace: string | null) => Promise<PanelBoardReadResponse>;
  readonly subscribeFact: (listener: () => void) => () => void;
}

export interface PanelBoardStore {
  getSnapshot(): PanelBoardRead;
  subscribe(listener: () => void): () => void;
  sync(input: PanelBoardStoreInput): void;
  refresh(): void;
  dispose(): void;
}

const EMPTY_READ: PanelBoardRead = {
  board: null,
  failed: false,
  detail: null,
  code: null,
  stale: false,
};

export function shouldDropPanels(workspace: string | null, previous: string | null): boolean {
  return workspace !== previous;
}

export function createPanelBoardStore(deps: PanelBoardStoreDeps): PanelBoardStore {
  let board: PanelBoardView | null = null;
  let failure: string | null = null;
  let failureCode: string | null = null;
  let stale = false;
  let active = false;
  let hasBoard = false;
  let input: PanelBoardStoreInput | undefined;
  let knownWorkspace: string | null | undefined;
  let generation = 0;
  let disposed = false;
  let snapshot = EMPTY_READ;
  const listeners = new Set<() => void>();
  let unsubscribeFact: (() => void) | null = null;

  const derive = (): PanelBoardRead =>
    active
      ? {
          board,
          failed: failure !== null,
          detail: failure,
          code: failureCode,
          stale,
        }
      : EMPTY_READ;

  const publish = (): void => {
    const next = derive();
    const changed = (Object.keys(next) as (keyof PanelBoardRead)[]).some(
      (key) => next[key] !== snapshot[key],
    );
    if (!changed) return;
    snapshot = next;
    for (const listener of [...listeners]) listener();
  };

  const startRead = (): void => {
    const mine = ++generation;
    const workspace = input?.workspace ?? null;
    void deps.read(workspace).then(
      (response) => {
        if (disposed || mine !== generation) return;
        if (response.ok !== true) {
          stale = hasBoard;
          failure = hasBoard ? null : (response.error?.message ?? '');
          failureCode = hasBoard ? null : (response.error?.code ?? null);
          publish();
          return;
        }
        failure = null;
        failureCode = null;
        stale = false;
        if (!Array.isArray(response.units)) {
          publish();
          return;
        }
        board = {
          units: response.units as PanelBoardView['units'],
          plugins: Array.isArray(response.plugins)
            ? (response.plugins as PanelBoardView['plugins'])
            : [],
          defaults: Array.isArray(response.defaults)
            ? (response.defaults as PanelBoardView['defaults'])
            : [],
          own: response.own === true,
          changed:
            typeof response.changed === 'object' && response.changed !== null
              ? (response.changed as PanelBoardView['changed'])
              : {},
        };
        hasBoard = true;
        publish();
      },
      (error: unknown) => {
        if (disposed || mine !== generation) return;
        stale = hasBoard;
        failure = hasBoard ? null : error instanceof Error ? error.message : String(error);
        failureCode = null;
        publish();
      },
    );
  };

  const ensureSubscribed = (): void => {
    if (unsubscribeFact !== null) return;
    unsubscribeFact = deps.subscribeFact(() => {
      if (disposed) return;
      generation += 1;
      if (input?.active === true) startRead();
    });
  };
  ensureSubscribed();

  return {
    getSnapshot() {
      return snapshot;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    sync(next) {
      if (disposed) {
        disposed = false;
        board = null;
        failure = null;
        failureCode = null;
        stale = false;
        hasBoard = false;
        input = undefined;
        knownWorkspace = undefined;
        snapshot = EMPTY_READ;
        ensureSubscribed();
      }
      const previous = input;
      if (
        previous !== undefined &&
        previous.refreshToken === next.refreshToken &&
        previous.workspace === next.workspace &&
        previous.active === next.active
      ) {
        return;
      }
      const workspaceChanged =
        knownWorkspace !== undefined && shouldDropPanels(next.workspace, knownWorkspace);
      knownWorkspace = next.workspace;
      input = next;
      active = next.active;
      generation += 1;
      if (workspaceChanged) {
        board = null;
        hasBoard = false;
      }
      if (!next.active) {
        hasBoard = false;
        publish();
        return;
      }
      publish();
      startRead();
    },
    refresh() {
      if (disposed) return;
      generation += 1;
      if (input?.active === true) startRead();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      generation += 1;
      input = undefined;
      if (unsubscribeFact !== null) {
        unsubscribeFact();
        unsubscribeFact = null;
      }
    },
  };
}
