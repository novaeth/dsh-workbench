import dayjs from 'dayjs';
import { Fragment, createElement as h, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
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
import type { ModuleSummary, PanelStep, SuiteWorld } from '@dsh-workbench/shared';
import { IconBrandMark } from '@dsh-workbench/shared';

import { Breadcrumbs, type StepTitleKeyOf } from '../board/Breadcrumbs';
import { BoardEmpty } from '../board/BoardEmpty';
import { BoardReadFailed } from '../board/BoardReadFailed';
import { PanelModules, type PanelModulesProps } from './PanelModules';
import { aggregateSummaries, selectBoardModules } from '../board/board-selection';
import { marketUnitUsableOf } from '../../market/market/market-scene';
import { boardCountsOf, boardStateOf, type BoardState } from '../board/board-state';
import { BoardGrid, ModuleHost, workspacePathOf } from '../board/BoardGrid';
import { LongTaskDetailSeat } from './LongTaskDetailSeat';
import type { RightbarController } from '../rightbar-controller';
import type { RightbarState } from './store';
import { rightbarPresentation, rightbarShown } from './presentation';
import { createSuiteWorld } from './suite-world';
import { useEnabledUnitsState } from './use-panels';
import { useBoardProbePublish } from '../board/use-board-probe';
import { reportPanelCrash, setPanelWorkspace } from '@/shared/hooks/runtime/panel-state-report';
import { Button, IconPanelLeftOutlineRegular, IconRefreshOutlineRegular, TextShimmer } from '@deepseek-ai/dsh-client-ui-primitives';
import styles from './Rightbar.module.css';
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

interface PanelHeaderProps
  extends Pick<PanelModulesProps, 'boardRead' | 'unitUsable' | 'workspace' | 'refreshToken' | 'onRetryRead'> {
  readonly rightbar: RightbarController;
  readonly t: Translate;
  readonly trail: readonly PanelStep[];
  readonly titleKeyOf: StepTitleKeyOf;
  readonly refreshing: boolean;
  readonly at: number | null;
  readonly refreshEnabled: boolean;
  readonly readStale: boolean;
  readonly onRefresh: () => void;
  readonly modulesOpen: boolean;
  readonly onModulesOpenChange: (open: boolean) => void;
  readonly noProject: boolean;
  readonly detailOpen: boolean;
}

function PanelHeader({
  rightbar,
  t,
  trail,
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
  noProject,
  detailOpen,
}: PanelHeaderProps) {
  return (
      <header className={`wb-panelHeader ${styles.panelHeader}`} data-window-drag>
        <div className={`wb-tabStrip ${styles.tabStrip}`}>
          <Breadcrumbs
            trail={trail}
            onGoTo={rightbar.goToPanel}
            titleKeyOf={titleKeyOf}
            t={t}
            {...(detailOpen
              ? { detail: { label: t('longTask.detail.title'), onClose: rightbar.closeDetail } }
              : {})}
          />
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
            {noProject ? null : (
              <PanelModules
                t={t}
                open={modulesOpen}
                onOpenChange={onModulesOpenChange}
                boardRead={boardRead}
                unitUsable={unitUsable}
                workspace={workspace}
                refreshToken={refreshToken}
                onRetryRead={onRetryRead}
                onOpenMarket={rightbar.openMarket}
              />
            )}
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
                onClick={rightbar.toggleRightbar}
              />
            </Tip>
          </div>
        </div>
      </header>
  );
}

interface BoardContentProps {
  rightbar: RightbarController;
  top: PanelStep;
  view: BoardState;
  world: SuiteWorld;
  panelWidth: number;
  panelToken: number;
  onPanelRefresh: () => void;
  onSummary: (id: string, summary: ModuleSummary) => void;
  onOpenModules: () => void;
  onCardFailure: (unit: string, reason: string) => void;
  manifestsFailed: boolean;
  readDetail: string | null;
  readCode?: string | null | undefined;
  onRetryRead: () => void;
  t: Translate;
}

function BoardContent(props: BoardContentProps) {
  const {
    rightbar,
    top,
    view,
    world,
    panelWidth,
    panelToken,
    onPanelRefresh,
    onSummary,
    onOpenModules,
    onCardFailure,
    manifestsFailed,
    readDetail,
    readCode,
    onRetryRead,
    t,
  } = props;
  const board = rightbar.units.board;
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
            onNavigate={rightbar.openPanel}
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
          onOpenMarket={rightbar.openMarket}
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
            onNavigate={rightbar.openPanel}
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
  const { modules, manifests, manifestReadFailure, manifestsSettled, titleKeyOf, state, sessions, workspaces, environments, panelToken, refreshPanel, retryBoardRead, capabilities, board } = rightbar.useWiring(props);
  const boardWorkspace = board.path;
  const noProject = board.noProject;
  const pending = board.pending;
  const panelRead = useEnabledUnitsState(panelToken, boardWorkspace, !noProject && !pending);
  const panelBoard = panelRead.board;
  const enabledUnits = panelBoard?.units ?? null;
  const [modulesOpen, setModulesOpen] = useState(false);
  const asideRef = useRef<HTMLElement | null>(null);
  const { setExpanded } = rightbar;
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
      style={{ width: panelWidth }}
      data-open={shown ? '' : undefined}
      data-fullscreen={fullscreen ? '' : undefined}
      data-wb-board={boardWorkspace ?? undefined}
      data-wb-open={shown ? '' : undefined}
      aria-label={props.t('rightbar.label')}
    >
      <PanelHeader
        rightbar={rightbar}
        t={props.t}
        trail={state.trail}
        titleKeyOf={titleKeyOf}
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
        refreshToken={panelToken}
        onRetryRead={retryBoardRead}
        noProject={noProject}
        detailOpen={detail !== null}
      />

      <PanelBody
        detail={detail}
        t={props.t}
        onCloseDetail={rightbar.closeDetail}
        board={{
          rightbar,
          top,
          view,
          world,
          panelWidth: panelPixels,
          panelToken,
          onPanelRefresh: refreshPanel,
          onSummary,
          onOpenModules: () => setModulesOpen(true),
          onCardFailure,
          manifestsFailed: manifestReadFailure !== null,
          readDetail: manifestReadFailure ?? panelRead.detail,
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
  readonly board: BoardContentProps;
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