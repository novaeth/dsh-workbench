import { createElement as h, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DshClientContext } from '@dsh-workbench/shared';
import type { ClientUnitRegistry } from '@/kernel/client/registry';
import type { Translate } from '@dsh-workbench/shared';
import { useCapabilityMap } from '@/shared/hooks/use-capability-gate';

import { LOCALE_NS } from '@dsh-workbench/shared';
import { Toast } from '@deepseek-ai/dsh-client-ui-primitives';
import { publishPanelHint } from '../panel-hint';
import { marketSettled, type MarketFreshness } from '../rightbar/market-freshness';
import { useCheckingOverBudget } from '../rightbar/use-checking-over-budget';
import { marketUpdatesOf, withClientRefusals } from '../rightbar/market-rows';
import { useMarketSnapshot } from '../rightbar/use-market-snapshot';
import { useMarketProjection } from '../rightbar/use-market-display';
import { MarketView } from '../rightbar/MarketView';
import type { MarketReadProblems } from '../rightbar/market-display';
import { currentToast, dequeueToast, enqueueToast, type ToastItem } from '../rightbar/market-toast';
import { pluginMarketOf, useRuntimeCapabilities } from '@/shared/hooks/use-runtime-capabilities';
import type { TitleResolve } from '../rightbar/market-names';
import { DiscoverPanel } from './DiscoverPanel';
import { MarketHeader } from './market-header';
import { useMarketTab } from './market-tab';
import { useEnabledUnits } from '../rightbar/use-panels';
import { moduleVersionsCheckedAt, runInstalledRead, useModuleVersions, type ModuleVersionsView } from './use-module-versions';
import { useMarketReload } from './use-market-reload';
import { useMarketSnapshotRefresh } from '../rightbar/use-market-snapshot';
import { useMarketCheckSummary } from '../rightbar/use-market-check-summary';
import { useMarketEntryScene, useUnitsValue } from './use-market-entry-scene';
import { MarketEntryGlyph } from './MarketEntryGlyph';
import { useMarketPanelScroll } from './use-market-panel-scroll';
import { AddModuleDialog } from './AddModuleDialog';
import type { AddModulePreset } from './use-add-module';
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
  return <Toast key={current.id} text={current.text} tone="success" onDone={onDone} />;
}

function useMarketToasts() {
  const [toasts, setToasts] = useState<readonly ToastItem[]>([]);
  const toastId = useRef(0);
  const notify = useCallback((text: string) => {
    toastId.current += 1;
    setToasts((current) => enqueueToast(current, { text, id: toastId.current }));
  }, []);
  const done = useCallback(() => setToasts((current) => dequeueToast(current)), []);
  return { toasts, notify, done };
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

function useMarketReadProblems(input: {
  readonly capabilityFailed: boolean;
  readonly manifestProblem: { readonly kind: 'timeout' | 'error'; readonly message: string } | null;
  readonly readFailure: string | null;
  readonly readFailureSource: 'versions' | 'market' | null;
  readonly pluginsFailure: string | null;
}): MarketReadProblems {
  const { capabilityFailed, manifestProblem, readFailure, readFailureSource, pluginsFailure } = input;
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
    marketProblem,
    read: installedRead,
  } = versions;
  const machineBoard = useEnabledUnits(0, null);
  const runtimeCapabilities = useRuntimeCapabilities();

  const [adding, setAdding] = useState<AddModulePreset | null>(null);
  const [acting, setActing] = useState(false);
  const { tab, setTab } = useMarketTab();
  const { installedDetailOpen, discoverDetailOpen, setInstalledDetailOpen, setDiscoverDetailOpen, installedPanel, discoverPanel, trackInstalledScroll, trackDiscoverScroll } = useMarketPanelScroll();
  const openAddModule = useCallback((): void => setAdding({ spec: '' }), []);
  const onBuildModule = useCallback((): void => buildModule(t('panels.createPrompt')), [buildModule, t]);
  const updates = useMemo(() => marketUpdatesOf(modules), [modules]);
  const installed = modules === null ? undefined : withClientRefusals(modules, units.refusals());

  const { reload, recheck, checkPart } = useMarketPanelReload({ versions, forceProbe, reloadCapability });

  const freshness: MarketFreshness = {
    loaded: capabilities !== null,
    checking: checking || versionsChecking,
    checkedAt,
  };
  const checkedOut = useCheckingOverBudget(freshness.checking);
  const busy = !marketSettled(freshness, installedRead, checkedOut) || acting;
  const headerBusy = busy && !capabilityFailed;
  const readProblems = useMarketReadProblems({
    capabilityFailed,
    manifestProblem,
    readFailure,
    readFailureSource,
    pluginsFailure,
  });
  const detailOpen = tab === 'installed' ? installedDetailOpen : discoverDetailOpen;
  const checkProgress = useMarketCheckSummary(modules, plugins);
  return (
    <div className={styles.marketPage} data-detail={detailOpen ? 'true' : 'false'}>
      {detailOpen ? null : (
        <MarketHeader
          t={t}
          idPrefix={MARKET_PANEL_ID}
          tab={tab}
          busy={headerBusy}
          checking={checkedOut ? false : checking || versionsAllChecking}
          checkTimedOut={checkedOut}
          {...(checkProgress === undefined || checkedOut ? {} : { checkProgress })}
          onTab={setTab}
          onReload={recheck}
          onAdd={openAddModule}
        />
      )}
      <div
        id={`${MARKET_PANEL_ID}-panel-installed`}
        ref={installedPanel}
        role="tabpanel"
        className={styles.marketPanel}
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
          notify={notify}
          onChanged={reload}
          onPending={setActing}
          updates={updates}
          modulesCheck={modulesCheck}
          pluginsCheck={pluginsCheck}
          marketProblem={marketProblem !== null}
          onCheck={checkPart}
          installed={installed}
          refusals={units.refusals()}
          unreadable={unreadable}
          readProblems={readProblems}
          readStale={versionsStale}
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
            notify(t(kind === 'removed' ? 'panels.market.toastModuleRemoved' : 'panels.market.toastModuleInstalled'));
          }}
        />
      </div>
      <div
        id={`${MARKET_PANEL_ID}-panel-discover`}
        ref={discoverPanel}
        role="tabpanel"
        className={styles.marketPanel}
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
