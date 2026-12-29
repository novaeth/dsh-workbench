import { useEffect, useMemo, useRef, useState } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { factOfRoute } from '@dsh-workbench/shared';
import type { ConfigSyncApplied } from '@dsh-workbench/shared/contract/protocol/config-sync';
import { CONFIG_SYNC_RESOURCE, CONFIG_SYNC_ROUTE } from '@dsh-workbench/shared/contract/protocol/config-sync';
import { readConfigSync } from '@/shared/hooks/data/config-sync-queries';
import { subscribeFactRevision } from '@/shared/hooks/data/use-facts';
import { postWrite } from '@/shared/hooks/runtime/use-host-write';
import { useSessionSnapshot } from '@/shared/hooks/runtime/use-session-snapshot';
import { bindIntents, browserTimers } from '@/kernel/client/store-kit';
import {
  createConfigSyncSession,
  type ConfigSyncSession,
  type ConfigSyncSessionSnapshot,
} from './config-sync-session';

const CONFIG_SYNC_INTENTS = ['selectSource', 'toggle', 'apply', 'retry'] as const;

export type ConfigSyncView = ConfigSyncSessionSnapshot &
  Pick<ConfigSyncSession, (typeof CONFIG_SYNC_INTENTS)[number]>;

export function useConfigSync(t: Translate, open: boolean): ConfigSyncView {
  const latest = useRef(t);
  useEffect(() => {
    latest.current = t;
  });
  const [session] = useState<ConfigSyncSession>(() =>
    createConfigSyncSession({
      read: readConfigSync,
      get write() {
        return (body: Record<string, unknown>) =>
          postWrite<ConfigSyncApplied>(
            'actions',
            CONFIG_SYNC_RESOURCE,
            body,
            latest.current('configSync.failed'),
          );
      },
      subscribeFact: (listener) => subscribeFactRevision(factOfRoute(CONFIG_SYNC_ROUTE), listener),
      timers: browserTimers,
    }),
  );
  useEffect(() => {
    session.setOpen(open);
  }, [session, open]);
  const snapshot = useSessionSnapshot(session);
  return useMemo<ConfigSyncView>(
    () => bindIntents(snapshot, session, CONFIG_SYNC_INTENTS),
    [snapshot, session],
  );
}