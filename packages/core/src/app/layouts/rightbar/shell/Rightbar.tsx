import dayjs from 'dayjs';
import { Fragment, createElement as h, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ComponentProps, type RefObject } from 'react';
import { Tip } from '@/shared/components/Tip';
import { StaleMark } from '@/shared/components/StaleMark';
import type { ClientUnitRegistry } from '@/kernel/client/registry';
import type {
  SessionsSnapshot,
  SnapshotSelectorHook,
  Translate,
  WorkspaceSnapshot,
} from '@dsh-workbench/shared';
import {
  CardAnchor,
  CardBoundary,
  CenteredState,
  Spinner,
} from '@dsh-workbench/shared';
import type { ModuleSummary, PanelStep, SuiteWorld } from '@dsh-workbench/shared';
import { IconBrandMark } from '@dsh-workbench/shared';
import { useCapabilityMap } from '@/shared/hooks/runtime/use-capability-gate';

import { Breadcrumbs, type BreadcrumbDetail, type StepTitleKeyOf } from '../board/Breadcrumbs';
import { publishBoardProbe, BOARD_PROBE_UNKNOWN } from '../board/board-fact';
import { BoardEmpty } from '../board/BoardEmpty';
import { BoardReadFailed } from '../board/BoardReadFailed';
import { PanelModules, type PanelModulesProps } from './PanelModules';
import { aggregateSummaries, selectBoardModules } from '../board/board-selection';
import { useMarketDisplay } from '../hooks/use-market-display';
import { boardCountsOf, boardStateOf, type BoardState } from '../board/board-state';
import { BoardGrid, ModuleHost, workspacePathOf } from '../board/BoardGrid';
import { LongTaskDetailSeat } from './LongTaskDetailSeat';
import type { BoardRegistry } from '@/kernel/client/board-registry';
import type { RightbarState } from './store';
import { rightbarPresentation } from './presentation';
import { createSuiteWorld } from './suite-world';
import { useBoardWorkspace, useEnabledUnitsState } from './use-panels';
import { reportPanelCrash, setPanelWorkspace } from '@/shared/hooks/runtime/panel-state-report';
import { Button, IconPanelLeftOutlineRegular, IconRefreshOutlineRegular, TextShimmer } from '@deepseek-ai/dsh-client-ui-primitives';
import styles from './Rightbar.module.css';

export interface RightbarProps extends RightbarActions {
  readonly t: Translate;
  readonly width: number;
  readonly viewportWidth: number;
  readonly canShow: boolean;
  readonly useSessions: SnapshotSelectorHook<SessionsSnapshot>;
  readonly useWorkspaces: SnapshotSelectorHook<WorkspaceSnapshot>;
  readonly useRightbar: SnapshotSelectorHook<RightbarState>;
}

export interface RightbarActions {
  applyRightbar: (presentation: { shown: boolean; track: boolean; fullscreen: boolean }) => void;
  toggleRightbar: () => void;
  openPanel: (step: PanelStep) => void;
  goToPanel: (index: number) => void;
  closeDetail: () => void;
  openMarket: () => void;
  buildModule: (prompt?: string) => void;
  reloadManifests: () => void;
  units: ClientUnitRegistry;
}

function ReadingState({
  t,
  textKey,
}: {
  readonly t: Translate;
  readonly textKey: 'panels.reading' | 'panels.readingManifests';
}) {
  return (
    <CenteredState
      icon={null}
      title={
        <span className={styles.readingRow}>
          <Spinner size={12} />
          <TextShimmer active>{t(textKey)}</TextShimmer>
        </span>
      }
    />
  );
}

interface PanelHeaderProps
  extends Pick<PanelModulesProps, 'boardRead' | 'unitUsable' | 'workspace' | 'refreshToken' | 'onRetryRead' | 'onOpenMarket'> {
  readonly t: Translate;
  readonly trail: readonly PanelStep[];
  readonly onGoTo: (index: number) => void;
  readonly titleKeyOf: StepTitleKeyOf;
  readonly refreshing: boolean;
  readonly at: number | null;
  readonly refreshEnabled: boolean;
  readonly readStale: boolean;
  readonly onRefresh: () => void;
  readonly modulesOpen: boolean;
  readonly onModulesOpenChange: (open: boolean) => void;
  readonly onCollapse: () => void;
  readonly detail?: BreadcrumbDetail | undefined;
}

function PanelHeader({
  t,
  trail,
  onGoTo,
  titleKeyOf,
  refreshing,
  at,
  refreshEnabled,
  readStale,
  onRefresh,
  modulesOpen,
  onModulesOpenChange,
  boardRead,
  unitUsable,
  workspace,
  refreshToken,
  onRetryRead,
  onOpenMarket,
  onCollapse,
  detail,
}: PanelHeaderProps) {
  return (
      <header className={`wb-panelHeader ${styles.panelHeader}`} data-window-drag>
        <div className={`wb-tabStrip ${styles.tabStrip}`}>
          <Breadcrumbs trail={trail} onGoTo={onGoTo} titleKeyOf={titleKeyOf} t={t} detail={detail} />
          <span className="wb-stripFill" />
          <div className="wb-stripChrome">
            {readStale ? (
              <StaleMark
                label={t('panels.refreshFailed')}
                disabled={refreshing || !refreshEnabled}
                onRetry={onRetryRead}
              />
            ) : null}
            <Tip
              label={
                refreshing
                  ? t('rightbar.refreshing')
                  : at === null
                    ? t('rightbar.refresh')
                    : `${t('rightbar.refresh')} · ${t('rightbar.updatedAt', {
                        time: dayjs(at).format('HH:mm'),
                      })}`
              }
            >
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className={`wb-stripButton${refreshing ? ' wb-spinning' : ''}`}
                aria-label={refreshing ? t('rightbar.refreshing') : t('rightbar.refresh')}
                disabled={refreshing || !refreshEnabled}
                icon={<IconRefreshOutlineRegular size={16} />}
                onClick={onRefresh}
              />
            </Tip>
            <PanelModules
              t={t}
              open={modulesOpen}
              onOpenChange={onModulesOpenChange}
              boardRead={boardRead}
              unitUsable={unitUsable}
              workspace={workspace}
              refreshToken={refreshToken}
              onRetryRead={onRetryRead}
              onOpenMarket={onOpenMarket}
            />
            <Tip label={t('rightbar.collapse')}>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="wb-stripButton"
                aria-label={t('rightbar.collapse')}
                icon={
                  <span className="wb-stripIconFlip">
                    <IconPanelLeftOutlineRegular size={16} />
                  </span>
                }
                onClick={onCollapse}
              />
            </Tip>
          </div>
        </div>
      </header>
  );
}

function BoardContent({
  top,
  view,
  world,
  board,
  panelWidth,
  panelToken,
  onPanelRefresh,
  onNavigate,
  onOpenMarket,
  onSummary,
  onOpenModules,
  onCardFailure,
  buildModule,
  manifestsFailed,
  readDetail,
  readCode,
  onRetryRead,
  t,
}: {
  top: PanelStep;
  view: BoardState;
  world: SuiteWorld;
  board: BoardRegistry;
  panelWidth: number;
  panelToken: number;
  onPanelRefresh: () => void;
  onNavigate: (step: PanelStep) => void;
  onOpenMarket: () => void;
  onSummary: (id: string, summary: ModuleSummary) => void;
  onOpenModules: () => void;
  onCardFailure: (unit: string, reason: string) => void;
  buildModule: (prompt?: string) => void;
  manifestsFailed: boolean;
  readDetail: string | null;
  readCode?: string | null | undefined;
  onRetryRead: () => void;
  t: Translate;
}) {
  const buildModuleWithPrompt = useCallback((): void => buildModule(t('panels.createPrompt')), [buildModule, t]);

  if (top.kind !== 'board') {
    const owner = board.stepOwner(top.kind);
    if (owner === undefined) {
      return <CenteredState icon={<IconBrandMark size={32} />} title={t('panels.unknownStep')} />;
    }
    const key = `${owner.id}:${top.kind}`;
    return (
      <CardAnchor key={key} unit={owner.id}>
        <CardBoundary
          unit={owner.id}
          resetKey={`${key}:${panelToken}:${workspacePathOf(world)}`}
          t={t}
          onFailure={(reason) => onCardFailure(owner.id, reason)}
        >
          <ModuleHost
            module={owner}
            step={top.kind}
            world={world}
            panelToken={panelToken}
            onPanelRefresh={onPanelRefresh}
            onNavigate={onNavigate}
            onOpenMarket={onOpenMarket}
            onSummary={onSummary}
            t={t}
          />
        </CardBoundary>
      </CardAnchor>
    );
  }

  return (
    <>
      {view.kind === 'reading-config' ? <ReadingState t={t} textKey="panels.reading" /> : null}
      {view.kind === 'reading-manifests' ? (
        <ReadingState t={t} textKey="panels.readingManifests" />
      ) : null}
      {view.kind === 'read-failed' ? (
        <div className={styles.boardReadFailedSeat}>
          <BoardReadFailed
            t={t}
            detail={readDetail}
            code={readCode}
            manifestsOnly={manifestsFailed}
            onRetry={onRetryRead}
          />
        </div>
      ) : null}
      {view.kind === 'empty' ? (
        <BoardEmpty
          t={t}
          variant={view.variant}
          onBuildModule={buildModuleWithPrompt}
          onOpenModules={onOpenModules}
          onOpenMarket={onOpenMarket}
        />
      ) : null}
      {view.kind === 'cards' ? (
        <>
          <BoardGrid
            entries={view.modules}
            panelWidth={panelWidth}
            world={world}
            panelToken={panelToken}
            onPanelRefresh={onPanelRefresh}
            onNavigate={onNavigate}
            onOpenMarket={onOpenMarket}
            onSummary={onSummary}
            onCardFailure={onCardFailure}
            t={t}
          />
        </>
      ) : null}
    </>
  );
}

export function Rightbar(props: RightbarProps) {
  const { units, modules, manifests, titleKeyOf, state, sessions, workspaces, panelToken, refreshPanel, retryBoardRead, capabilities, board } = useRightbarWiring(props);
  const boardWorkspace = board.path;
  const panelRead = useEnabledUnitsState(panelToken, boardWorkspace);
  const panelBoard = panelRead.board;
  const enabledUnits = panelBoard?.units ?? null;
  const [modulesOpen, setModulesOpen] = useState(false);
  const asideRef = useRef<HTMLElement | null>(null);

  const { unitUsable } = useMarketDisplay([], []);
  const visibleModules = selectBoardModules(enabledUnits, (id) => modules.byId(id), unitUsable);
  const view = boardStateOf({
    configRead: panelBoard !== null,
    configFailed: panelRead.failed,
    manifestsFailed: units.manifestReadFailure() !== null,
    manifestsSettled: units.manifestsSettled(),
    modules: visibleModules,
    counts: boardCountsOf(enabledUnits),
  });

  const world = createSuiteWorld({
    workspaces,
    sessions,
    manifests,
    units: enabledUnits,
    capabilities,
    ...(board.workspace === null ? {} : { selectedWorkspaceId: board.workspace.workspaceId }),
  });
  const [summaries, setSummaries] = useState<Record<string, ModuleSummary>>({});
  const onSummary = useCallback((id: string, next: ModuleSummary) => {
    setSummaries((prev) => ({ ...prev, [id]: next }));
  }, []);
  const onCardFailure = useCallback((unit: string, reason: string) => {
    reportPanelCrash({ unit, reason });
  }, []);
  useEffect(() => {
    setPanelWorkspace(boardWorkspace);
  }, [boardWorkspace]);
  const shownModules = view.kind === 'cards' ? view.modules : [];
  const summary = aggregateSummaries(
    shownModules
      .map((entry) => summaries[entry.module.id])
      .filter((item): item is ModuleSummary => item !== undefined),
  );
  const feedEnabled = shownModules.length > 0 || view.kind === 'reading-config';

  const shown = state.expanded;
  useBoardProbePublish({ asideRef, boardWorkspace, shown });
  const presentation = rightbarPresentation({
    shown,
    viewportWidth: props.viewportWidth,
    canShow: props.canShow,
  });
  const { fullscreen } = presentation;
  const panelWidth = fullscreen ? '100vw' : props.width > 0 ? `${props.width}px` : '100%';
  const panelPixels = fullscreen ? props.viewportWidth : props.width > 0 ? props.width : 0;
  const applyRightbar = props.applyRightbar;
  useLayoutEffect(() => {
    applyRightbar({ shown, track: presentation.track, fullscreen: presentation.fullscreen });
  }, [applyRightbar, shown, presentation.track, presentation.fullscreen]);

  const top = state.trail[state.trail.length - 1] ?? { kind: 'board' };
  const detail = state.detail;
  return (
    <aside
      ref={asideRef}
      className={`wb-rightbar ${styles.panel}`}
      style={{ width: panelWidth }}
      data-open={shown ? '' : undefined}
      data-fullscreen={fullscreen ? '' : undefined}
      data-wb-board={boardWorkspace ?? undefined}
      data-wb-open={shown ? '' : undefined}
      aria-label={props.t('rightbar.label')}
    >
      <PanelHeader
        t={props.t}
        trail={state.trail}
        onGoTo={props.goToPanel}
        titleKeyOf={titleKeyOf}
        refreshing={summary.refreshing}
        refreshEnabled={feedEnabled}
        readStale={panelRead.stale || units.manifestReadFailure() !== null}
        at={summary.at}
        onRefresh={refreshPanel}
        modulesOpen={modulesOpen}
        onModulesOpenChange={setModulesOpen}
        boardRead={panelRead}
        unitUsable={unitUsable}
        workspace={boardWorkspace}
        refreshToken={panelToken}
        onRetryRead={retryBoardRead}
        onOpenMarket={() => props.openMarket()}
        onCollapse={props.toggleRightbar}
        {...(detail === null
          ? {}
          : { detail: { label: props.t('longTask.detail.title'), onClose: props.closeDetail } })}
      />

      <PanelBody
        detail={detail}
        t={props.t}
        onCloseDetail={props.closeDetail}
        board={{
          top,
          view,
          world,
          board: modules,
          panelWidth: panelPixels,
          panelToken,
          onPanelRefresh: refreshPanel,
          onNavigate: (step: PanelStep) => props.openPanel(step),
          onOpenMarket: () => props.openMarket(),
          onSummary,
          onOpenModules: () => setModulesOpen(true),
          onCardFailure,
          buildModule: props.buildModule,
          manifestsFailed: units.manifestReadFailure() !== null,
          readDetail: units.manifestReadFailure() ?? panelRead.detail,
          readCode: panelRead.code,
          onRetryRead: retryBoardRead,
          t: props.t,
        }}
      />
    </aside>
  );
}

function PanelBody({
  detail,
  t,
  onCloseDetail,
  board,
}: {
  readonly detail: RightbarState['detail'];
  readonly t: Translate;
  readonly onCloseDetail: () => void;
  readonly board: ComponentProps<typeof BoardContent>;
}) {
  const detailOpen = detail !== null;
  return (
    <div className="wb-panelBody">
      <div
        className={styles.boardLayer}
        data-hidden={detailOpen ? '' : undefined}
        aria-hidden={detailOpen ? true : undefined}
        inert={detailOpen}
      >
        <BoardContent {...board} />
      </div>
      {detail === null ? null : (
        <div className={styles.detailLayer}>
          <LongTaskDetailSeat detail={detail} t={t} onBack={onCloseDetail} />
        </div>
      )}
    </div>
  );
}

function useBoardProbePublish(input: {
  readonly asideRef: RefObject<HTMLElement | null>;
  readonly boardWorkspace: string | null;
  readonly shown: boolean;
}) {
  const { asideRef, boardWorkspace, shown } = input;
  useLayoutEffect(() => {
    const el = asideRef.current;
    const drawnNow = (): boolean => {
      if (el === null) return false;
      const style = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      return style.visibility !== 'hidden' && style.display !== 'none' && box.width > 0 && box.height > 0;
    };
    const publish = (): void => {
      publishBoardProbe({
        workbench: true,
        where: boardWorkspace ?? '',
        bar: true,
        board: boardWorkspace ?? '',
        open: shown,
        drawn: drawnNow(),
      });
    };
    publish();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(publish);
    if (observer !== null && el !== null) observer.observe(el);
    return () => {
      observer?.disconnect();
      publishBoardProbe(BOARD_PROBE_UNKNOWN);
    };
  }, [asideRef, boardWorkspace, shown]);
}

function useRightbarWiring(props: RightbarProps) {
  const units = props.units;
  const subscribeUnits = useCallback((listener: () => void) => units.subscribe(listener), [units]);
  const unitsRevision = useCallback(() => units.version(), [units]);
  useSyncExternalStore(subscribeUnits, unitsRevision);

  const modules = units.board;
  const manifests = units.manifests();
  const titleKeyOf = (kind: string): string | undefined => modules.stepOwner(kind)?.steps?.[kind]?.titleKey;

  const state = props.useRightbar((snapshot) => snapshot);
  const sessions = props.useSessions((snapshot) => snapshot);
  const workspaces = props.useWorkspaces((snapshot) => snapshot);

  const [panelToken, setPanelToken] = useState(0);
  const refreshPanel = useCallback(() => setPanelToken((value) => value + 1), []);
  const reloadManifests = props.reloadManifests;
  const retryBoardRead = useCallback((): void => {
    refreshPanel();
    reloadManifests();
  }, [refreshPanel, reloadManifests]);
  const { capabilities } = useCapabilityMap(panelToken);
  const board = useBoardWorkspace(workspaces, sessions);
  return { units, subscribeUnits, unitsRevision, modules, manifests, titleKeyOf, state, sessions, workspaces, panelToken, refreshPanel, retryBoardRead, capabilities, board };
}
