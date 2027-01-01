import { createElement as h, useCallback, useEffect, useMemo, useState } from 'react';
import type { DshClientContext } from '@dsh-workbench/shared';
import type { ClientUnitRegistry } from '@/kernel/client/registry';
import type { UnitManifests } from '@/kernel/client/unit-manifests';
import type { Translate } from '@dsh-workbench/shared';

import { Spinner } from '@dsh-workbench/shared';
import { IconWarningOutlineRegular, Toast } from '@deepseek-ai/dsh-client-ui-primitives';
import { publishPanelHint } from '../panel-hint';
import { useMarketCheckState } from '../rightbar/market-check/market-check';
import { MarketSceneView } from '../rightbar/market-sections/market-scene-view';
import { useMarketViewState } from '../rightbar/market-sections/use-market-view-state';
import type { MarketReadProblems } from '../rightbar/market-rows/market-display';
import { currentToast, type ToastItem } from '../rightbar/market-state/market-toast';
import { useMarketToasts } from '../rightbar/hooks/use-market-toast';
import { pluginMarketOf, useRuntimeCapabilities } from '@/shared/hooks/runtime/use-runtime-capabilities';
import type { TitleResolve } from '../rightbar/market-rows/market-names';
import { DiscoverPanel } from './discover/DiscoverPanel';
import { MarketHeader } from './market/market-header';
import { useMarketTab } from './market/market-tab';
import { useEnabledUnits } from '../rightbar/shell/use-panels';
import { moduleVersionsCheckedAt, runInstalledRead, runWorkbenchVersionCheck, type ModuleVersionsView } from './market/use-module-versions';
import { useMarketReload } from './market/use-market-reload';
import { useMarketSnapshotRefresh } from '../rightbar/hooks/use-market-snapshot';
import { useMarketEntryScene, useMarketRead } from './market/market-scene';
import { MarketEntryGlyph } from './market/MarketEntryGlyph';
import { useMarketPanelScroll } from './market/use-market-panel-scroll';
import { AddModuleDialog } from './add/AddModuleDialog';
import type { AddModulePreset } from './add/use-add-module';
import { AddTaskProvider, useAddTaskEntry } from './add/use-add-task';
import type { MarketAddTaskModule } from '../rightbar/market-state/market-add-task';
import { useRuntimeSidebarEdition } from '@/app/layouts/sidebar/edition';
import styles from './market-shared.module.css';

export const MARKET_PANEL_ID = 'workbench-market';

export function makeMarketEntryIcon(
  units: ClientUnitRegistry,
  manifestReads: UnitManifests,
  t: Translate,
  titleOf: TitleResolve,
) {
  return function MarketEntry({ size = 16 }: { size?: number }) {
    const { versions, display, snapshotPhase } = useMarketEntryScene(units, manifestReads, t, titleOf);
    const hint = display.badge;
    const edition = useRuntimeSidebarEdition();

    useEffect(() => {
      publishPanelHint(MARKET_PANEL_ID, hint);
    }, [hint]);

    useEffect(
      () => () => {
        publishPanelHint(MARKET_PANEL_ID, null);
      },
      [],
    );

    useEffect(() => {
      if (versions.modules !== null) return;
      void runInstalledRead();
    }, [versions.modules]);

    const debug = `${String(display.marketRows.length)}/${versions.modules === null ? 'null' : String(versions.modules.length)}/${snapshotPhase}`;

    return <MarketEntryGlyph size={size} hint={edition === 'official' ? hint : null} debug={debug} />;
  };
}

function MarketToast({
  toasts,
  onDone,
}: {
  readonly toasts: readonly ToastItem[];
  readonly onDone: () => void;
}) {
  const current = currentToast(toasts);
  if (current === undefined) return null;
  if (current.kind === 'progress') {
    return <Toast key={current.id} text={current.text} icon={<Spinner size={14} />} onDone={onDone} />;
  }
  if (current.kind === 'warning') {
    return (
      <Toast
        key={current.id}
        text={current.text}
        icon={<IconWarningOutlineRegular size={14} aria-hidden="true" />}
        onDone={onDone}
      />
    );
  }
  return <Toast key={current.id} text={current.text} tone="success" onDone={onDone} />;
}

function useMarketPanelReload(input: {
  readonly versions: ModuleVersionsView;
  readonly forceProbe: () => void;
  readonly reloadCapability: () => void;
}) {
  const { versions, forceProbe, reloadCapability } = input;
  const reloadSnapshot = useMarketSnapshotRefresh();
  return useMarketReload({
    checkedAt: moduleVersionsCheckedAt(versions),
    forceProbe,
    reloadCapability,
    reloadVersions: versions.reload,
    reloadSnapshot,
  });
}

function useMarketReadProblems(
  capabilityFailed: boolean,
  manifestProblem: { readonly kind: 'timeout' | 'error'; readonly message: string } | null,
  readFailure: string | null,
  readFailureSource: 'versions' | 'market' | null,
  pluginsFailure: string | null,
): MarketReadProblems {
  return useMemo(
    () => ({
      ...(capabilityFailed ? { capability: { kind: 'capability' as const } } : {}),
      ...(manifestProblem === null
        ? {}
        : {
            manifests: {
              kind: manifestProblem.kind === 'timeout' ? ('manifests-timeout' as const) : ('manifests' as const),
              detail: manifestProblem.message,
            },
          }),
      ...(readFailure !== null && readFailureSource === 'versions'
        ? { versions: { kind: 'versions' as const, detail: readFailure } }
        : {}),
      ...(pluginsFailure === null ? {} : { plugins: { kind: 'plugins' as const, detail: pluginsFailure } }),
    }),
    [capabilityFailed, manifestProblem, readFailure, readFailureSource, pluginsFailure],
  );
}

function useMarketPanelDerived(input: {
  readonly t: Translate;
  readonly buildModule: (prompt?: string) => void;
  readonly versions: ModuleVersionsView;
  readonly forceProbe: () => void;
  readonly reloadCapability: () => void;
  readonly setAdding: (next: AddModulePreset | null) => void;
  readonly notify: (text: string) => void;
}) {
  const { t, buildModule, versions, forceProbe, reloadCapability, setAdding, notify } = input;
  const openAddModule = useCallback((): void => setAdding({ spec: '' }), [setAdding]);
  const onBuildModule = useCallback((): void => buildModule(t('panels.createPrompt')), [buildModule, t]);
  const { reload, recheck, checkPart } = useMarketPanelReload({ versions, forceProbe, reloadCapability });
  const checkWorkbench = useCallback((): void => {
    void runWorkbenchVersionCheck(true).then((hasUpdate) => {
      if (hasUpdate === false) notify(t('panels.market.toastAlreadyLatest'));
    });
  }, [notify, t]);
  return { openAddModule, onBuildModule, reload, recheck, checkPart, checkWorkbench };
}

export function MarketPanel({
  t,
  units,
  manifestReads,
  titleOf,
  buildModule,
  add,
}: {
  t: Translate;
  units: ClientUnitRegistry;
  manifestReads: UnitManifests;
  titleOf: TitleResolve;
  buildModule: (prompt?: string) => void;
  add: MarketAddTaskModule;
}) {
  const { toasts, notify, done } = useMarketToasts();
  const read = useMarketRead(units, manifestReads, t, titleOf);
  const { versions, manifestProblem, capability: capabilityView } = read;
  const { capabilities, checkedAt, checking, failed: capabilityFailed, forceProbe, reload: reloadCapability } = capabilityView;
  const {
    modules,
    unreadable,
    readFailure,
    readFailureSource,
    pluginsFailure,
    stale: versionsStale,
    plugins,
    workbench,
    checking: versionsChecking,
    allChecking: versionsAllChecking,
    modulesCheck,
    pluginsCheck,
    workbenchCheck,
    marketProblem,
    read: installedRead,
  } = versions;
  const machineBoard = useEnabledUnits(0, null);
  const runtimeCapabilities = useRuntimeCapabilities();

  const [adding, setAdding] = useState<AddModulePreset | null>(null);
  const [acting, setActing] = useState(false);

  const { tab, setTab } = useMarketTab();
  const { installedDetailOpen, discoverDetailOpen, setInstalledDetailOpen, setDiscoverDetailOpen, installedPanel, discoverPanel, trackInstalledScroll, trackDiscoverScroll } = useMarketPanelScroll();
  const { openAddModule, onBuildModule, reload, recheck, checkPart, checkWorkbench } = useMarketPanelDerived({ t, buildModule, versions, forceProbe, reloadCapability, setAdding, notify });

  const check = useMarketCheckState({
    capabilities: { loaded: capabilities !== null, checking, failed: capabilityFailed, checkedAt },
    versions: { checking: versionsChecking, allChecking: versionsAllChecking, modulesCheck, installedRead },
    modules,
    plugins,
    workbench,
    acting,
  });
  const { headerBusy } = check;
  const addEntry = useAddTaskEntry({ t, busy: headerBusy, dialogOpen: adding !== null, add });
  const readProblems = useMarketReadProblems(capabilityFailed, manifestProblem, readFailure, readFailureSource, pluginsFailure);
  const marketView = useMarketViewState({
    t,
    read,
    runtimePluginMarket: pluginMarketOf(runtimeCapabilities),
    check,
    onChanged: reload,
    onPending: setActing,
    modulesCheck,
    pluginsCheck,
    workbenchCheck,
    onCheckWorkbench: checkWorkbench,
    marketProblem: marketProblem !== null,
    onCheck: checkPart,
    unreadable,
    readProblems,
    defaults: machineBoard?.defaults ?? [],
    changed: machineBoard?.changed ?? {},
    onBuildModule,
    onDetailChange: setInstalledDetailOpen,
  });
  const detailOpen = tab === 'installed' ? installedDetailOpen : discoverDetailOpen;
  return (
    <AddTaskProvider add={add}>
      <div className={styles.marketPage} data-detail={detailOpen ? 'true' : 'false'} data-window-drag>
        {detailOpen ? null : (
          <MarketHeader
            t={t}
            idPrefix={MARKET_PANEL_ID}
            tab={tab}
            busy={headerBusy}
            checking={check.checking}
            readStale={versionsStale}
            {...(check.progress === undefined ? {} : { checkProgress: check.progress })}
            onTab={setTab}
            onReload={recheck}
            onAdd={openAddModule}
            addLabel={addEntry.label}
            {...(addEntry.status === undefined ? {} : { addStatus: addEntry.status })}
            addDisabled={addEntry.disabled}
          />
        )}
        <div
          id={`${MARKET_PANEL_ID}-panel-installed`}
          ref={installedPanel}
          role="tabpanel"
          className={styles.marketPanel}
          data-window-drag-exclude
          hidden={tab !== 'installed'}
          onScroll={trackInstalledScroll}
        >
          <MarketSceneView state={marketView} />
          <AddModuleDialog
            t={t}
            open={adding !== null}
            {...(adding === null || adding.spec === '' ? {} : { preset: adding })}
            onClose={() => setAdding(null)}
            onInstalled={(kind) => {
              reload({ force: true });
              if (kind === 'removed') notify(t('panels.market.toastModuleRemoved'));
            }}
          />
        </div>
        <div
          id={`${MARKET_PANEL_ID}-panel-discover`}
          ref={discoverPanel}
          role="tabpanel"
          className={styles.marketPanel}
          data-window-drag-exclude
          hidden={tab !== 'discover'}
          onScroll={trackDiscoverScroll}
        >
          <DiscoverPanel
            t={t}
            active={tab === 'discover'}
            onShowInstalled={() => setTab('installed')}
            onAddModule={setAdding}
            onDetailChange={setDiscoverDetailOpen}
          />
        </div>
        <MarketToast toasts={toasts} onDone={done} />
      </div>
    </AddTaskProvider>
  );
}

export function marketTitleResolver(ctx: DshClientContext): TitleResolve {
  return (title) =>
    title === undefined ? '' : (ctx.locale.resolveText?.({ zh: title.zh, en: title.en }) ?? title.zh);
}
