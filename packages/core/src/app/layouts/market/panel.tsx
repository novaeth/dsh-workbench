import { createElement as h, useCallback, useEffect, useMemo, useState } from 'react';
import type { DshClientContext } from '@dsh-workbench/shared';
import type { ClientUnitRegistry } from '@/kernel/client/registry';
import type { Translate } from '@dsh-workbench/shared';
import { useCapabilityMap } from '@/shared/hooks/runtime/use-capability-gate';

import { LOCALE_NS, Spinner } from '@dsh-workbench/shared';
import { Toast } from '@deepseek-ai/dsh-client-ui-primitives';
import { publishPanelHint } from '../panel-hint';
import { marketSettled, type MarketFreshness } from '../rightbar/market-rows/market-freshness';
import { useCheckingOverBudget } from '../rightbar/hooks/use-checking-over-budget';
import { marketUpdatesOf, withClientRefusals } from '../rightbar/market-rows/market-rows';
import { useMarketSnapshot } from '../rightbar/hooks/use-market-snapshot';
import { useMarketProjection } from '../rightbar/hooks/use-market-display';
import { MarketView } from '../rightbar/market-sections/MarketView';
import type { MarketReadProblems } from '../rightbar/market-rows/market-display';
import { currentToast, type ToastItem } from '../rightbar/market-state/market-toast';
import { useMarketToasts } from '../rightbar/hooks/use-market-toast';
import { pluginMarketOf, useRuntimeCapabilities } from '@/shared/hooks/runtime/use-runtime-capabilities';
import type { TitleResolve } from '../rightbar/market-rows/market-names';
import { DiscoverPanel } from './discover/DiscoverPanel';
import { MarketHeader } from './market/market-header';
import { useMarketTab } from './market/market-tab';
import { useEnabledUnits } from '../rightbar/shell/use-panels';
import { moduleVersionsCheckedAt, runInstalledRead, runWorkbenchVersionCheck, useModuleVersions, type ModuleVersionsView } from './market/use-module-versions';
import { useMarketReload } from './market/use-market-reload';
import { useMarketSnapshotRefresh } from '../rightbar/hooks/use-market-snapshot';
import { useMarketCheckSummary } from '../rightbar/hooks/use-market-check-summary';
import { useMarketEntryScene, useUnitsValue } from './market/use-market-entry-scene';
import { MarketEntryGlyph } from './market/MarketEntryGlyph';
import { useMarketPanelScroll } from './market/use-market-panel-scroll';
import { AddModuleDialog } from './add/AddModuleDialog';
import type { AddModulePreset } from './add/use-add-module';
import { useAddTaskEntry } from './add/use-add-task';
import { useRuntimeSidebarEdition } from '@/app/layouts/sidebar/edition';
import styles from './MarketPage.module.css';

export const MARKET_PANEL_ID = 'workbench-market';

function makeMarketEntryIcon(units: ClientUnitRegistry, t: Translate, titleOf: TitleResolve) {
  return function MarketEntry({ size = 16 }: { size?: number }) {
    const snapshotRead = useMarketSnapshot(0);
    const { versions, displayRows, shared, checking } = useMarketEntryScene(units, t, titleOf);
    const display = useMarketProjection({ snapshotRead, rows: displayRows, shared, checking });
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

    const debug = `${String(displayRows.length)}/${versions.modules === null ? 'null' : String(versions.modules.length)}/${snapshotRead.phase}`;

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
  return current.kind === 'progress' ? (
    <Toast key={current.id} text={current.text} icon={<Spinner size={14} />} onDone={onDone} />
  ) : (
    <Toast key={current.id} text={current.text} tone="success" onDone={onDone} />
  );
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
  readonly units: ClientUnitRegistry;
  readonly buildModule: (prompt?: string) => void;
  readonly modules: ModuleVersionsView['modules'];
  readonly versions: ModuleVersionsView;
  readonly forceProbe: () => void;
  readonly reloadCapability: () => void;
  readonly setAdding: (next: AddModulePreset | null) => void;
  readonly notify: (text: string) => void;
}) {
  const { t, units, buildModule, modules, versions, forceProbe, reloadCapability, setAdding, notify } = input;
  const openAddModule = useCallback((): void => setAdding({ spec: '' }), [setAdding]);
  const onBuildModule = useCallback((): void => buildModule(t('panels.createPrompt')), [buildModule, t]);
  const updates = useMemo(() => marketUpdatesOf(modules), [modules]);
  const installed = modules === null ? undefined : withClientRefusals(modules, units.refusals());
  const { reload, recheck, checkPart } = useMarketPanelReload({ versions, forceProbe, reloadCapability });
  const checkWorkbench = useCallback((): void => {
    void runWorkbenchVersionCheck(true).then((hasUpdate) => {
      if (hasUpdate === false) notify(t('panels.market.toastAlreadyLatest'));
    });
  }, [notify, t]);
  return { openAddModule, onBuildModule, updates, installed, reload, recheck, checkPart, checkWorkbench };
}

function MarketPanel({
  t,
  units,
  titleOf,
  buildModule,
}: {
  t: Translate;
  units: ClientUnitRegistry;
  titleOf: TitleResolve;
  buildModule: (prompt?: string) => void;
}) {
  const { toasts, notify, done } = useMarketToasts();
  const manifests = useUnitsValue(units, (source) => source.manifests());
  const installable = useUnitsValue(units, (source) => source.installable());
  const manifestProblem = useUnitsValue(units, (source) => source.manifestReadProblem());
  const { capabilities, checkedAt, checking, failed: capabilityFailed, forceProbe, reload: reloadCapability } = useCapabilityMap(0);
  const versions = useModuleVersions();
  const {
    modules,
    unreadable,
    readFailure,
    readFailureSource,
    pluginsFailure,
    stale: versionsStale,
    plugins,
    workbench,
    selfUpdate,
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
  const { openAddModule, onBuildModule, updates, installed, reload, recheck, checkPart, checkWorkbench } = useMarketPanelDerived({ t, units, buildModule, modules, versions, forceProbe, reloadCapability, setAdding, notify });

  const freshness: MarketFreshness = { loaded: capabilities !== null, checking: checking || versionsChecking, checkedAt };
  const checkedOut = useCheckingOverBudget(freshness.checking);
  const busy = !marketSettled(freshness, installedRead, checkedOut) || acting;
  const headerBusy = busy && !capabilityFailed;
  const addEntry = useAddTaskEntry({ t, busy: headerBusy, dialogOpen: adding !== null });
  const readProblems = useMarketReadProblems(capabilityFailed, manifestProblem, readFailure, readFailureSource, pluginsFailure);
  const detailOpen = tab === 'installed' ? installedDetailOpen : discoverDetailOpen;
  const checkProgress = useMarketCheckSummary(modules, plugins, workbench, modulesCheck.checking);
  return (
    <div className={styles.marketPage} data-detail={detailOpen ? 'true' : 'false'} data-window-drag>
      {detailOpen ? null : (
        <MarketHeader
          t={t}
          idPrefix={MARKET_PANEL_ID}
          tab={tab}
          busy={headerBusy}
          checking={checkedOut ? false : checking || versionsAllChecking}
          checkTimedOut={checkedOut}
          readStale={versionsStale}
          {...(checkProgress === undefined || checkedOut ? {} : { checkProgress })}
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
        <MarketView
          t={t}
          titleOf={titleOf}
          manifests={manifests}
          installable={installable}
          capabilities={capabilities}
          runtimePluginMarket={pluginMarketOf(runtimeCapabilities)}
          freshness={freshness}
          checkTimedOut={checkedOut}
          capabilityReady={checkedAt !== null}
          onChanged={reload}
          onPending={setActing}
          updates={updates}
          modulesCheck={modulesCheck}
          pluginsCheck={pluginsCheck}
          workbenchCheck={workbenchCheck}
          onCheckWorkbench={checkWorkbench}
          marketProblem={marketProblem !== null}
          onCheck={checkPart}
          installed={installed}
          refusals={units.refusals()}
          unreadable={unreadable}
          readProblems={readProblems}
          installedRead={installedRead}
          workbench={workbench}
          selfUpdate={selfUpdate}
          plugins={plugins}
          defaults={machineBoard?.defaults ?? []}
          changed={machineBoard?.changed ?? {}}
          onBuildModule={onBuildModule}
          onDetailChange={setInstalledDetailOpen}
        />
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
  );
}

export function registerMarketPanel(ctx: DshClientContext, units: ClientUnitRegistry, buildModule: (prompt?: string) => void): void {
  const t = ctx.locale.bind(LOCALE_NS);
  const titleOf: TitleResolve = (title) =>
    title === undefined ? '' : (ctx.locale.resolveText?.({ zh: title.zh, en: title.en }) ?? title.zh);

  ctx.slots.inject('sidebar.panellist', () =>
    ctx.slots.register(
      {
        name: 'sidebar.panellist',
        id: MARKET_PANEL_ID,
        order: 30,
        locale: LOCALE_NS,
        label: () => t('panels.tab.market'),
      },
      makeMarketEntryIcon(units, t, titleOf),
    ),
  );

  ctx.slots.inject('main', () =>
    ctx.slots.register(
      {
        name: 'main',
        key: MARKET_PANEL_ID,
        locale: LOCALE_NS,
        inject: () => ({ units, titleOf, buildModule }),
      },
      MarketPanel,
    ),
  );
}
