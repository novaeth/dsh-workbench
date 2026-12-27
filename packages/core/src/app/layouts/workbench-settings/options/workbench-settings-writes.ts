import type { WriteOutcome } from '@dsh-workbench/shared';

export type SettingsRowKey = 'moduleModel' | 'diyPresetSource' | 'mcpOnDemand' | 'updatePrerelease';

export interface SettingsWriteState {
  readonly busy: boolean;
  readonly failed: string | null;
}

export interface WorkbenchSettingsWrites {
  subscribe(listener: () => void): () => void;
  getSnapshot(): Readonly<Partial<Record<SettingsRowKey, SettingsWriteState>>>;
  writeOf(key: SettingsRowKey): SettingsWriteState;
  send(
    key: SettingsRowKey,
    request: Record<string, unknown>,
    networkText: string,
  ): Promise<{ readonly ok: boolean }>;
}

export interface WorkbenchSettingsWritesOptions {
  readonly write: (
    request: Record<string, unknown>,
    networkText: string,
  ) => Promise<WriteOutcome<unknown>>;
}

const IDLE: SettingsWriteState = { busy: false, failed: null };

export function createWorkbenchSettingsWrites(
  options: WorkbenchSettingsWritesOptions,
): WorkbenchSettingsWrites {
  let state: Readonly<Partial<Record<SettingsRowKey, SettingsWriteState>>> = {};
  const listeners = new Set<() => void>();
  const publish = (next: Readonly<Partial<Record<SettingsRowKey, SettingsWriteState>>>): void => {
    state = next;
    for (const listener of [...listeners]) listener();
  };
  const put = (key: SettingsRowKey, next: SettingsWriteState): void => {
    publish({ ...state, [key]: next });
  };
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => state,
    writeOf: (key) => state[key] ?? IDLE,
    async send(key, request, networkText) {
      put(key, { busy: true, failed: null });
      const outcome = await options.write(request, networkText);
      put(key, { busy: false, failed: outcome.ok ? null : outcome.message });
      return { ok: outcome.ok };
    },
  };
}
