import { createContext, createElement as h, useCallback, useContext, useMemo, useState, useSyncExternalStore } from 'react';
import type { ReactNode, Translate } from '@dsh-workbench/shared';
import type {
  WorkbenchSettingsRequest,
  WorkbenchSettingsSnapshot,
} from '@dsh-workbench/shared/contract/protocol/workbench-settings';
import {
  WORKBENCH_SETTINGS_RESOURCE,
  WORKBENCH_SETTINGS_ROUTE,
} from '@dsh-workbench/shared/contract/protocol/workbench-settings';
import { useApiResource } from '@/shared/hooks/data/use-api-resource';
import { postWrite } from '@/shared/hooks/runtime/use-host-write';
import {
  createWorkbenchSettingsWrites,
  type SettingsRowKey,
  type SettingsWriteState,
} from './workbench-settings-writes';

interface WorkbenchSettingsSectionValue {
  readonly snapshot: WorkbenchSettingsSnapshot | undefined;
  readonly readFailed: boolean;
  retry(): void;
  send(
    key: SettingsRowKey,
    request: WorkbenchSettingsRequest,
    networkText: string,
  ): Promise<{ readonly ok: boolean }>;
  writeOf(key: SettingsRowKey): SettingsWriteState;
}

export interface WorkbenchSettingsRowHandle {
  readonly snapshot: WorkbenchSettingsSnapshot | undefined;
  readonly readFailed: boolean;
  readonly writeFailed: string | null;
  readonly busy: boolean;
  readonly error: string | null;
  retry(): void;
  send(request: WorkbenchSettingsRequest): Promise<{ readonly ok: boolean }>;
}

const Section = createContext<WorkbenchSettingsSectionValue | null>(null);

export function WorkbenchSettingsProvider({ children }: { readonly children: ReactNode }): JSX.Element {
  const [revision, setRevision] = useState(0);
  const [store] = useState(() =>
    createWorkbenchSettingsWrites({
      write: (request, networkText) =>
        postWrite('actions', WORKBENCH_SETTINGS_RESOURCE, request, networkText),
    }),
  );
  const writes = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const state = useApiResource<WorkbenchSettingsSnapshot>(WORKBENCH_SETTINGS_ROUTE, {}, revision);
  const snapshot = state.phase === 'ready' ? state.value : undefined;
  const readFailed = state.phase === 'error';
  const retry = useCallback((): void => setRevision((current) => current + 1), []);
  const writeOf = useCallback(
    (key: SettingsRowKey): SettingsWriteState => writes[key] ?? { busy: false, failed: null },
    [writes],
  );
  const value = useMemo<WorkbenchSettingsSectionValue>(
    () => ({ snapshot, readFailed, retry, send: store.send, writeOf }),
    [snapshot, readFailed, retry, store, writeOf],
  );
  return h(Section.Provider, { value }, children);
}

export function useWorkbenchSettingsSection(): WorkbenchSettingsSectionValue {
  const value = useContext(Section);
  if (value === null) throw new Error('工作台设置行必须放在 WorkbenchSettingsProvider 里');
  return value;
}

export function useWorkbenchSettingsRow(
  key: SettingsRowKey,
  t: Translate,
  networkText: string,
): WorkbenchSettingsRowHandle {
  const section = useWorkbenchSettingsSection();
  const write = section.writeOf(key);
  return {
    snapshot: section.snapshot,
    readFailed: section.readFailed,
    writeFailed: write.failed,
    busy: write.busy,
    error: write.failed ?? (section.readFailed ? t('workbenchSettings.readFailed') : null),
    retry: section.retry,
    send: (request) => section.send(key, request, networkText),
  };
}
