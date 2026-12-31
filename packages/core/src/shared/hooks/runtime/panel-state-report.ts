import { PANEL_STATE_PATH, apiPost } from '@dsh-workbench/shared';
import type { PanelCardError, PanelCardPhase } from '@dsh-workbench/shared/host-internal/unit';
import { createRuntimeSlot } from '@/kernel/client/runtime-slot';

const FLUSH_MS = 400;

interface PendingRead {
  readonly unit: string;
  readonly route: string;
  readonly phase: PanelCardPhase;
  readonly at: number;
  readonly error?: PanelCardError;
}

export interface PanelStateReportInput {
  readonly unit: string;
  readonly route: string;
  readonly phase: PanelCardPhase;
  readonly error?: PanelCardError | undefined;
}

export interface PanelCrashReportInput {
  readonly unit: string;
  readonly reason: string;
}

export interface PanelStateRuntime {
  setWorkspace(path: string | null): void;
  reportRead(input: PanelStateReportInput): void;
  reportCrash(input: PanelCrashReportInput): void;
  dispose(): void;
}

export function unitOfRoute(route: string): string | null {
  const cut = route.indexOf('/');
  return cut <= 0 ? null : route.slice(0, cut);
}

export function createPanelStateRuntime(): PanelStateRuntime {
  let workspace: string | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const pending = new Map<string, PendingRead>();

  function flush(): void {
    timer = null;
    const target = workspace;
    const cards = [...pending.values()];
    pending.clear();
    if (target === null || cards.length === 0) return;
    void apiPost(`${PANEL_STATE_PATH}/cards`, { workspace: target, cards }).catch(() => undefined);
  }

  return {
    setWorkspace: (path) => {
      if (path === workspace) return;
      const previous = workspace;
      workspace = path;
      if (previous !== null) pending.clear();
    },
    reportRead: (input) => {
      pending.set(`${input.unit}\u0000${input.route}`, {
        unit: input.unit,
        route: input.route,
        phase: input.phase,
        at: Date.now(),
        ...(input.error === undefined ? {} : { error: input.error }),
      });
      if (timer !== null) return;
      timer = setTimeout(flush, FLUSH_MS);
    },
    reportCrash: (input) => {
      const target = workspace;
      if (target === null) return;
      void apiPost(`${PANEL_STATE_PATH}/crash`, {
        workspace: target,
        unit: input.unit,
        reason: input.reason,
        at: Date.now(),
      }).catch(() => undefined);
    },
    dispose: () => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      pending.clear();
      workspace = null;
    },
  };
}

const slot = createRuntimeSlot(createPanelStateRuntime());

export function installPanelStateRuntime(runtime: PanelStateRuntime): void {
  slot.install(runtime);
}

export function setPanelWorkspace(path: string | null): void {
  slot.current().setWorkspace(path);
}

export function reportPanelRead(input: PanelStateReportInput): void {
  slot.current().reportRead(input);
}

export function reportPanelCrash(input: PanelCrashReportInput): void {
  slot.current().reportCrash(input);
}
