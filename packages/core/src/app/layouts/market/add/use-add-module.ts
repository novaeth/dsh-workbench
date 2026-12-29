import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { readBundleInspection, readBundleRegistries } from '@/shared/hooks/data/bundle-queries';
import { dropCapabilityConclusion } from '@/shared/hooks/runtime/capability-store';
import { postWrite } from '@/shared/hooks/runtime/use-host-write';
import {
  beginMarketAddTask,
  failMarketAddTask,
  marketAddTask,
  marketAddTaskModule,
  markMarketAddTaskUnresponsive,
  setMarketAddTaskActionFailure,
  settleMarketAddTask,
  subscribeMarketAddTask,
} from '../../rightbar/market-state/market-add-task';
import {
  readRegistryPrefs,
  writeRegistryChoice,
  writeRegistryCustom,
} from './add-module-registry-prefs';
import { createAddModuleSession } from './add-module-session';
import type {
  AddModuleClock,
  AddModulePreset,
  AddModuleSession,
  AddModuleSnapshot,
  AddModuleState,
  AddModuleTexts,
} from './add-module-session-types';
import { bindIntents } from '@/kernel/client/store-kit';

export type {
  AddModuleInstallTarget,
  AddModulePreset,
  AddModulePhase,
  AddModulePreview,
  AddModuleProblem,
  AddModuleState,
  AddModuleTarget,
} from './add-module-session-types';

export interface UseAddModuleOptions {
  readonly t: Translate;
  readonly onInstalled: (kind?: 'installed' | 'removed') => void;
  readonly failedText: string;
  readonly inspectTimeoutText: string;
  readonly inspectFailedText: string;
  readonly preset?: AddModulePreset | undefined;
}

const clock: AddModuleClock = {
  now: () => Date.now(),
  setTimeout: (run, ms) => globalThis.setTimeout(run, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

const ADD_MODULE_INTENTS = [
  'setSpec',
  'setChoice',
  'setCustom',
  'toggleRegistry',
  'closeRegistry',
  'toggleGuide',
  'check',
  'edit',
  'install',
  'cancelInstall',
  'retryDeps',
  'removeIt',
] as const;

export function useAddModule(options: UseAddModuleOptions): AddModuleState {
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });
  const [session] = useState<AddModuleSession>(() =>
    createAddModuleSession({
      ...(options.preset === undefined ? {} : { preset: options.preset }),
      readInspection: (spec, registry) => readBundleInspection(spec, registry),
      readRegistries: () => readBundleRegistries(),
      get write() {
        return (body: Record<string, unknown>) =>
          postWrite<unknown>('provision', '', body, latest.current.failedText);
      },
      registryPrefs: {
        read: readRegistryPrefs,
        writeChoice: writeRegistryChoice,
        writeCustom: writeRegistryCustom,
      },
      ledger: {
        begin: beginMarketAddTask,
        settle: settleMarketAddTask,
        fail: failMarketAddTask,
        actionFailure: setMarketAddTaskActionFailure,
        recoverSupply: (requestId, supply) => marketAddTaskModule()?.recoverSupply(requestId, supply),
        unresponsive: markMarketAddTaskUnresponsive,
        current: marketAddTask,
        subscribe: subscribeMarketAddTask,
      },
      get onInstalled() {
        return (kind?: 'installed' | 'removed') => latest.current.onInstalled(kind);
      },
      dropCapabilityConclusion,
      get translate() {
        return () => latest.current.t;
      },
      get texts() {
        return (): AddModuleTexts => ({
          failed: latest.current.failedText,
          inspectTimeout: latest.current.inspectTimeoutText,
          inspectFailed: latest.current.inspectFailedText,
        });
      },
      newRequestId: () => globalThis.crypto.randomUUID(),
      clock,
    }),
  );
  useEffect(() => {
    session.start();
    return () => session.dispose();
  }, [session]);
  const snapshot: AddModuleSnapshot = useSyncExternalStore(
    session.subscribe,
    session.snapshot,
    session.snapshot,
  );
  return useMemo<AddModuleState>(
    () => bindIntents(snapshot, session, ADD_MODULE_INTENTS),
    [snapshot, session],
  );
}
