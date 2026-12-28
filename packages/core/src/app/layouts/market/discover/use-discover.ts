import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import type { AddModulePreset } from '../add/add-module-session';
import { postWrite } from '@/shared/hooks/runtime/use-host-write';
import { readMarketDiscover, readMarketSources } from '@/shared/hooks/data/market-queries';
import { CAPABILITY_FACT } from '@/shared/hooks/runtime/use-capabilities';
import { subscribeFactRevision } from '@/shared/hooks/data/use-facts';
import { invalidateMarketSource, refreshMarketSource } from '../market/use-module-versions';
import { localeNow } from './discover-view';
import {
  createDiscoverSession,
  type DiscoverController,
  type DiscoverSnapshot,
  type DiscoverSession,
} from './discover-session';
import { bindIntents } from '@/shared/hooks/store-kit';

export type { InstallTarget } from './discover-session';
export type { MarketSourceConfig } from '@dsh-workbench/shared/contract/protocol/market-index';
export type { DiscoverController } from './discover-session';

const DISCOVER_INTENTS = [
  'reload',
  'setQuery',
  'setCategory',
  'toggleLabel',
  'setSort',
  'showMore',
  'openDetail',
  'closeDetail',
  'setDetailEntry',
  'setChoice',
  'setManageOpen',
  'setInitOpen',
  'initialize',
  'enableSource',
  'readOnlySource',
  'addSource',
  'removeSourceById',
  'selectSource',
  'install',
] as const;

export function useDiscover(
  t: Translate,
  active: boolean,
  onAddModule: (preset: AddModulePreset) => void,
): DiscoverController {
  const latest = useRef({ t, onAddModule });
  useEffect(() => {
    latest.current = { t, onAddModule };
  });
  const [session] = useState<DiscoverSession>(() =>
    createDiscoverSession({
      readDiscover: (options) => readMarketDiscover(options),
      readSources: () => readMarketSources(),
      get writeSources() {
        return (body: Record<string, unknown>) =>
          postWrite<unknown>(
            'actions',
            'market-sources',
            body,
            latest.current.t('panels.discover.failed'),
          );
      },
      subscribeFact: (listener) => subscribeFactRevision(CAPABILITY_FACT, listener),
      invalidateMarketSource,
      refreshMarketSource,
      get onAddModule() {
        return (preset: AddModulePreset) => latest.current.onAddModule(preset);
      },
      get translate() {
        return () => latest.current.t;
      },
      locale: localeNow(),
      newSourceId: () => globalThis.crypto.randomUUID(),
      timers: {
        setTimeout: (run, ms) => globalThis.setTimeout(run, ms),
        clearTimeout: (handle) =>
          globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
      },
    }),
  );
  useEffect(() => {
    if (active) session.activate();
  }, [active, session]);
  useEffect(() => () => session.dispose(), [session]);
  const snapshot: DiscoverSnapshot = useSyncExternalStore(
    session.subscribe,
    session.snapshot,
    session.snapshot,
  );
  return useMemo<DiscoverController>(
    () => ({ ...bindIntents(snapshot, session, DISCOVER_INTENTS), t }),
    [snapshot, session, t],
  );
}
