import dayjs from 'dayjs';
import { Fragment, createElement as h, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Tip } from '@/shared/components/Tip';
import { StaleMark } from '@/shared/components/StaleMark';
import type {
  EnvironmentView,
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
import { cx, type ModuleSummary, type PanelStep, type SuiteWorld } from '@dsh-workbench/shared';
import { IconBrandMark } from '@dsh-workbench/shared';

import { Breadcrumbs } from '../board/Breadcrumbs';
import { BoardEmpty } from '../board/BoardEmpty';
import { BoardReadFailed } from '../board/BoardReadFailed';
import { PanelModules, type PanelModulesProps } from './PanelModules';
import { aggregateSummaries, selectBoardModules } from '../board/board-selection';
import { marketUnitUsableOf } from '../../market/market/market-scene';
import { boardCountsOf, boardStateOf, type BoardState } from '../board/board-state';
import { BoardGrid, ModuleHost, workspacePathOf } from '../board/BoardGrid';
import { LongTaskDetailSeat } from './LongTaskDetailSeat';
import type { RightbarBoardScene, RightbarController, RightbarHeaderScene } from '../rightbar-controller';
import type { RightbarState } from './store';
import { rightbarPresentation, rightbarShown } from './presentation';
import { createSuiteWorld } from './suite-world';
import { useEnabledUnitsState } from '../../market/shared/use-panels';
import { useBoardProbePublish } from '../board/use-board-probe';
import { reportPanelCrash, setPanelWorkspace } from '@/shared/hooks/runtime/panel-state-report';
import { Button, IconPanelLeftOutlineRegular, IconRefreshOutlineRegular, TextShimmer } from '@deepseek-ai/dsh-client-ui-primitives';
import styles from './Rightbar.module.css';
import stripStyles from './StripButton.module.css';
import { useRightbarPresentation } from './use-rightbar-presentation';

export interface RightbarProps {
  readonly t: Translate;
  readonly width: number;
  readonly viewportWidth: number;
  readonly canShow: boolean;
  readonly useEnvironments: SnapshotSelectorHook<readonly EnvironmentView[]>;
  readonly useSessions: SnapshotSelectorHook<SessionsSnapshot>;
  readonly useWorkspaces: SnapshotSelectorHook<WorkspaceSnapshot>;
  readonly useWorkbenchWorkspaces?: SnapshotSelectorHook<WorkspaceSnapshot> | undefined;
  readonly rightbar: RightbarController;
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

interface PanelHeaderProps {
  readonly scene: RightbarHeaderScene;
  readonly rightbar: RightbarController;
  readonly t: Translate;
  readonly refreshing: boolean;
  readonly at: number | null;
  readonly refreshEnabled: boolean;
  readonly readStale: boolean;
  readonly onRefresh: () => void;
  readonly modulesOpen: boolean;
  readonly onModulesOpenChange: (open: boolean) => void;
  readonly boardRead: PanelModulesProps['boardRead'];
  readonly unitUsable: PanelModulesProps['unitUsable'];
  readonly workspace: PanelModulesProps['workspace'];
}

function PanelHeader({
  scene,
  rightbar,
  t,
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
}: PanelHeaderProps) {
  return (
      <header className={styles.panelHeader} data-window-drag>
        <div className={styles.tabStrip}>
          <Breadcrumbs
            trail={scene.trail}
            onGoTo={rightbar.store.goTo}
            titleKeyOf={scene.titleKeyOf}
            t={t}
            {...(scene.detailOpen
              ? { detail: { label: t('longTask.detail.title'), onClose: rightbar.store.closeDetail } }
              : {})}
          />
          <span className={styles.stripFill} />
          <div className={styles.stripChrome}>
            {readStale ? (
              <StaleMark
                label={t('panels.refreshFailed')}
                disabled={refreshing || !refreshEnabled}
                onRetry={scene.onRetryRead}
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
                className={cx(stripStyles.button, refreshing && 'wb-spinning')}
                aria-label={refreshing ? t('rightbar.refreshing') : t('rightbar.refresh')}
                disabled={refreshing || !refreshEnabled}
                icon={<IconRefreshOutlineRegular size={16} />}
                onClick={onRefresh}
              />
            </Tip>
            {scene.noProject ? null : (
              <PanelModules
                t={t}
                open={modulesOpen}
                onOpenChange={onModulesOpenChange}
                boardRead={boardRead}
                unitUsable={unitUsable}
                workspace={workspace}
                refreshToken={scene.refreshToken}
                onRetryRead={scene.onRetryRead}
                onOpenMarket={rightbar.openMarket}
              />
            )}
            <Tip label={t('rightbar.collapse')}>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className={stripStyles.button}
                aria-label={t('rightbar.collapse')}
                icon={
                  <span className={stripStyles.flip}>
                    <IconPanelLeftOutlineRegular size={16} />
                  </span>
                }
                onClick={rightbar.store.toggleExpanded}
              />
            </Tip>
          </div>
        </div>
      </header>
  );
}

interface BoardContentProps {
  readonly scene: RightbarBoardScene;
  readonly rightbar: RightbarController;
  readonly top: PanelStep;
  readonly view: BoardState;
  readonly world: SuiteWorld;
  readonly panelWidth: number;
  readonly onSummary: (id: string, next: ModuleSummary) => void;
  readonly onOpenModules: () => void;
  readonly onCardFailure: (unit: string, reason: string) => void;
  readonly manifestsFailed: boolean;
  readonly readDetail: string | null;
  readonly readCode?: string | null | undefined;
  readonly t: Translate;
}

function BoardContent(props: BoardContentProps) {
  const {
    scene,
    rightbar,
    top,
    view,
    world,
    panelWidth,
    onSummary,
    onOpenModules,
    onCardFailure,
    manifestsFailed,
    readDetail,
    readCode,
    t,
  } = props;
  const board = scene.modules;
  const buildModuleWithPrompt = useCallback((): void => rightbar.buildModule(t('panels.createPrompt')), [rightbar, t]);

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
          resetKey={`${key}:${scene.panelToken}:${workspacePathOf(world)}`}
          t={t}
          onFailure={(reason) => onCardFailure(owner.id, reason)}
        >
          <ModuleHost
            module={owner}
            step={top.kind}
            world={world}
            panelToken={scene.panelToken}
            onPanelRefresh={scene.refreshPanel}
            onNavigate={rightbar.store.open}
            onOpenMarket={rightbar.openMarket}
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
            onRetry={scene.retryBoardRead}
          />
        </div>
      ) : null}
      {view.kind === 'empty' ? (
        <BoardEmpty
          t={t}
          variant={view.variant}
          onBuildModule={buildModuleWithPrompt}
          onOpenModules={onOpenModules}
          onOpenMarket={rightbar.openMarket}
        />
      ) : null}
      {view.kind === 'cards' ? (
        <>
          <BoardGrid
            entries={view.modules}
            panelWidth={panelWidth}
            world={world}
            panelToken={scene.panelToken}
            onPanelRefresh={scene.refreshPanel}
            onNavigate={rightbar.store.open}
            onOpenMarket={rightbar.openMarket}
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
  const rightbar = props.rightbar;
  const store = rightbar.store;
  const scene = rightbar.useWiring(props);
  const {
    modules,
    manifests,
    manifestReadFailure,
    manifestsSettled,
    state,
    sessions,
    workspaces,
    environments,
    panelToken,
    refreshPanel,
    capabilities,
    board,
  } = scene.board;
  const boardWorkspace = board.root;
  const noProject = board.noProject;
  const pending = board.pending;
  const panelRead = useEnabledUnitsState(panelToken, boardWorkspace, !noProject && !pending);
  const panelBoard = panelRead.board;
  const enabledUnits = panelBoard?.units ?? null;
  const [modulesOpen, setModulesOpen] = useState(false);
  const asideRef = useRef<HTMLElement | null>(null);
  const { setExpanded } = store;
  const mainPanelActive = rightbar.usePanelActive((active) => active);

  const unitUsable = marketUnitUsableOf(capabilities);
  const visibleModules = selectBoardModules(enabledUnits, (id) => modules.byId(id), unitUsable);
  const view = boardStateOf({
    configRead: panelBoard !== null,
    configFailed: panelRead.failed,
    manifestsFailed: manifestReadFailure !== null,
    manifestsSettled,
    modules: visibleModules,
    counts: boardCountsOf(enabledUnits),
    noProject,
    pending,
  });

  const world = createSuiteWorld({
    workspaces,
    sessions,
    environments,
    manifests,
    units: enabledUnits,
    capabilities,
    context: board,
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
  const feedEnabled = !noProject && !pending && (shownModules.length > 0 || view.kind === 'reading-config');

  const shown = rightbarShown(state.expanded, mainPanelActive);
  useBoardProbePublish({ asideRef, boardWorkspace, shown });
  const presentation = rightbarPresentation({
    shown,
    viewportWidth: props.viewportWidth,
    canShow: props.canShow,
  });
  const { fullscreen, collapse } = presentation;
  useLayoutEffect(() => {
    if (collapse) setExpanded(false);
  }, [collapse, setExpanded]);
  const panelWidth = fullscreen ? '100vw' : props.width > 0 ? `${props.width}px` : '100%';
  const panelPixels = fullscreen ? props.viewportWidth : props.width > 0 ? props.width : 0;
  useRightbarPresentation(rightbar.applyRightbar, rightbar.releaseRightbar, {
    shown,
    track: presentation.track,
    fullscreen: presentation.fullscreen,
  });

  const top = state.trail[state.trail.length - 1] ?? { kind: 'board' };
  const detail = state.detail;
  return (
    <aside
      ref={asideRef}
      className={`wb-rightbar ${styles.panel}`}
      data-wb-rightbar=""
      style={{ width: panelWidth }}
      data-open={shown ? '' : undefined}
      data-fullscreen={fullscreen ? '' : undefined}
      data-wb-board={boardWorkspace ?? undefined}
      data-wb-open={shown ? '' : undefined}
      aria-label={props.t('rightbar.label')}
    >
      <PanelHeader
        scene={scene.header}
        rightbar={rightbar}
        t={props.t}
        refreshing={summary.refreshing}
        refreshEnabled={feedEnabled}
        readStale={panelRead.stale || manifestReadFailure !== null}
        at={summary.at}
        onRefresh={refreshPanel}
        modulesOpen={modulesOpen}
        onModulesOpenChange={setModulesOpen}
        boardRead={panelRead}
        unitUsable={unitUsable}
        workspace={boardWorkspace}
      />

      <PanelBody detail={detail} t={props.t} onCloseDetail={store.closeDetail}>
        <BoardContent
          scene={scene.board}
          rightbar={rightbar}
          top={top}
          view={view}
          world={world}
          panelWidth={panelPixels}
          onSummary={onSummary}
          onOpenModules={() => setModulesOpen(true)}
          onCardFailure={onCardFailure}
          manifestsFailed={manifestReadFailure !== null}
          readDetail={manifestReadFailure ?? panelRead.detail}
          readCode={panelRead.code}
          t={props.t}
        />
      </PanelBody>
    </aside>
  );
}

function PanelBody({
  detail,
  t,
  onCloseDetail,
  children,
}: {
  readonly detail: RightbarState['detail'];
  readonly t: Translate;
  readonly onCloseDetail: () => void;
  readonly children: ReactNode;
}) {
  const detailOpen = detail !== null;
  return (
    <div className={styles.panelBody}>
      <div
        className={styles.boardLayer}
        data-hidden={detailOpen ? '' : undefined}
        aria-hidden={detailOpen ? true : undefined}
        inert={detailOpen}
      >
        {children}
      </div>
      {detail === null ? null : (
        <div className={styles.detailLayer}>
          <LongTaskDetailSeat detail={detail} t={t} onBack={onCloseDetail} />
        </div>
      )}
    </div>
  );
}
