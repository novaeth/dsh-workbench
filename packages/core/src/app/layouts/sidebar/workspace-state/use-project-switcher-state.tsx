import { createElement as h, useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import type { EnvironmentView, ReactNode, Translate, WorkspaceView } from '@dsh-workbench/shared';
import type { Attention } from '@/modules/sessions';
import type { WorkspaceMenuOpen } from '../workspace/WorkspaceRowAction';
import styles from '../workspace/ProjectSwitcher.module.css';
import {
  workspacePickerInitialState,
  workspacePickerReduce,
  workspacePickerSceneOf,
  type WorkspacePickerUngrouped,
} from './workspace-picker';
import { workspaceOptions } from './workspace-items';

export type ProjectSwitcherUngrouped = WorkspacePickerUngrouped;

interface ProjectSwitcherStateInput {
  readonly items: readonly WorkspaceView[];
  readonly current: WorkspaceView | null;
  readonly attention: Attention;
  readonly recency: ReadonlyMap<string, number>;
  readonly environments?: readonly EnvironmentView[] | undefined;
  readonly compact?: boolean;
  readonly loading?: boolean | undefined;
  readonly t: Translate;
  readonly menuWorkspaceId: string | null;
  readonly pickerClose: number;
  readonly openWorkspaceMenu: (workspace: WorkspaceView, open: WorkspaceMenuOpen) => void;
  readonly ungrouped?: ProjectSwitcherUngrouped | undefined;
}

export function useProjectSwitcherState({
  items,
  current,
  attention,
  recency,
  environments = [],
  compact = false,
  loading = false,
  t,
  menuWorkspaceId,
  pickerClose,
  openWorkspaceMenu,
  ungrouped,
}: ProjectSwitcherStateInput) {
  const [state, dispatch] = useReducer(workspacePickerReduce, pickerClose, workspacePickerInitialState);
  const triggerAreaRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (state.open) return;
    dispatch({ type: 'trigger-hover', triggerHover: triggerAreaRef.current?.matches(':hover') ?? false });
    dispatch({ type: 'hover', hoverId: null });
  }, [state.open]);

  useEffect(() => {
    dispatch({ type: 'picker-close', pickerClose });
  }, [pickerClose]);

  const setOpen = useCallback(
    (next: boolean): void => {
      dispatch({ type: 'open-change', open: next, order: { attention: attention.byWorkspace, recency } });
    },
    [attention.byWorkspace, recency],
  );
  const setHoverId = useCallback((hoverId: string | null): void => {
    dispatch({ type: 'hover', hoverId });
  }, []);
  const setTriggerHover = useCallback((triggerHover: boolean): void => {
    dispatch({ type: 'trigger-hover', triggerHover });
  }, []);

  const byId = useMemo(() => new Map(items.map((workspace) => [workspace.workspaceId, workspace])), [items]);
  const scene = useMemo(
    () =>
      workspacePickerSceneOf({
        state,
        items,
        current,
        attention,
        recency,
        environments,
        compact,
        loading,
        t,
        menuWorkspaceId,
        ungrouped,
      }),
    [state, items, current, attention, recency, environments, compact, loading, t, menuWorkspaceId, ungrouped],
  );
  const options = useMemo(
    () =>
      workspaceOptions({
        rows: scene.rows,
        byId,
        t,
        onHover: setHoverId,
        onMenu: openWorkspaceMenu,
      }),
    [scene.rows, byId, t, setHoverId, openWorkspaceMenu],
  );
  const valueNodes = useMemo(() => {
    const out = new Map<string, ReactNode>();
    for (const [workspaceId, label] of scene.valueLabels) {
      out.set(
        workspaceId,
        <span className={styles.triggerName}>
          <span className={styles.dir}>{label.dir}</span>
          {label.name === '' ? null : <span className={styles.name}>{label.name}</span>}
        </span>,
      );
    }
    return out;
  }, [scene.valueLabels]);

  return {
    open: scene.open,
    setOpen,
    setHoverId,
    triggerAreaRef,
    triggerHover: state.triggerHover,
    setTriggerHover,
    currentId: scene.currentId,
    byId,
    options,
    valueNodes,
    triggerTooltip: scene.trigger.tooltip,
    revealId: scene.revealId,
    triggerWorkspace: scene.trigger.workspace,
    triggerMenuOpen: scene.trigger.menuOpen,
    triggerActionActive: scene.trigger.actionActive,
    triggerContextMenu: scene.trigger.contextMenu,
    matches: scene.matches,
  };
}
