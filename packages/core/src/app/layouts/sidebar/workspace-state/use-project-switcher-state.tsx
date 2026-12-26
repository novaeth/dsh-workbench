import { createElement as h, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EnvironmentView, ReactNode, Translate, WorkspaceView } from '@dsh-workbench/shared';
import { attentionListRank, type Attention, type WorkspaceAttention } from '@/modules/sessions';
import type { WorkspaceMenuOpen } from '../workspace/WorkspaceRowAction';
import styles from '../workspace/ProjectSwitcher.module.css';
import { displayNameOf, workspaceTooltipOf } from './workspace-name';
import { workspaceSections, revealTargetOf } from './workspace-groups';
import { workspaceOptions, type UngroupedItem } from './workspace-items';

export interface ProjectSwitcherUngrouped extends UngroupedItem {
  readonly present: boolean;
  readonly active: boolean;
}

interface WorkspaceOrderSnapshot {
  readonly attention: ReadonlyMap<string, WorkspaceAttention>;
  readonly recency: ReadonlyMap<string, number>;
}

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
  openWorkspaceMenu,
  ungrouped,
}: ProjectSwitcherStateInput) {
  const ungroupedPresent = ungrouped?.present === true;
  const ungroupedActive = ungrouped?.active === true;
  const ungroupedId = ungrouped?.id ?? '';
  const ungroupedLabel = ungrouped?.label ?? '';
  const [open, setOpen] = useState(false);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [triggerHover, setTriggerHover] = useState(false);
  const [frozenOrder, setFrozenOrder] = useState<WorkspaceOrderSnapshot | null>(null);
  const triggerAreaRef = useRef<HTMLDivElement | null>(null);
  const previousMenu = useRef<string | null>(null);
  const pointerInPicker = useRef(false);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const reset = (): void => {
      pointerInPicker.current = false;
    };
    document.addEventListener('pointerdown', reset, true);
    return () => {
      document.removeEventListener('pointerdown', reset, true);
    };
  }, []);

  useEffect(() => {
    if (open) return;
    setTriggerHover(triggerAreaRef.current?.matches(':hover') ?? false);
    setHoverId(null);
  }, [open]);

  useEffect(() => {
    if (previousMenu.current !== null && menuWorkspaceId === null && !pointerInPicker.current) setOpen(false);
    previousMenu.current = menuWorkspaceId;
  }, [menuWorkspaceId]);

  const markPointerInPicker = useCallback((): void => {
    pointerInPicker.current = true;
  }, []);

  const currentId = ungroupedActive ? ungroupedId : (current?.workspaceId ?? '');
  const ordering = useMemo(
    () => frozenOrder ?? { attention: attention.byWorkspace, recency },
    [frozenOrder, attention.byWorkspace, recency],
  );
  const byId = useMemo(() => new Map(items.map((workspace) => [workspace.workspaceId, workspace])), [items]);
  const tooltips = useMemo(
    () => new Map(items.map((workspace) => [workspace.workspaceId, workspaceTooltipOf(workspace, environments, t)])),
    [items, environments, t],
  );
  const sections = useMemo(
    () =>
      workspaceSections(
        items,
        {
          workspaces: t('project.group.workspaces'),
          defaultWorkspace: t('project.group.defaultWorkspace'),
          workshop: t('project.group.workshop'),
        },
        {
          rankOf: (workspace) => attentionListRank(ordering.attention.get(workspace.workspaceId)),
          recencyOf: (workspace) => ordering.recency.get(workspace.workspaceId) ?? 0,
          environments,
        },
      ),
    [items, ordering, t, environments],
  );
  const revealId = useMemo(() => {
    if (ungroupedActive) return ungroupedId;
    const rankOf = (workspace: WorkspaceView): number => {
      const own = ordering.attention.get(workspace.workspaceId);
      if (own === undefined || own.severity === 'ongoing') return Number.POSITIVE_INFINITY;
      return attentionListRank(own);
    };
    return revealTargetOf(sections, rankOf, current)?.workspaceId ?? null;
  }, [sections, ordering.attention, current, ungroupedActive, ungroupedId]);
  const options = useMemo(
    () =>
      workspaceOptions({
        sections,
        currentId,
        revealId,
        hoverId,
        openMenuId: menuWorkspaceId,
        t,
        attention: attention.byWorkspace,
        tooltips,
        onHover: setHoverId,
        onMenu: openWorkspaceMenu,
        ungrouped: ungroupedPresent ? { id: ungroupedId, label: ungroupedLabel } : undefined,
      }),
    [
      sections,
      currentId,
      revealId,
      hoverId,
      menuWorkspaceId,
      t,
      attention.byWorkspace,
      tooltips,
      openWorkspaceMenu,
      ungroupedPresent,
      ungroupedId,
      ungroupedLabel,
    ],
  );
  const valueNodes = useMemo(() => {
    const out = new Map<string, ReactNode>();
    for (const workspace of items) {
      const { dir, name } = displayNameOf(workspace, t('project.group.defaultWorkspace'));
      out.set(
        workspace.workspaceId,
        <span className={styles.triggerName}>
          <span className={styles.dir}>{dir}</span>
          {name === '' ? null : <span className={styles.name}>{name}</span>}
        </span>,
      );
    }
    return out;
  }, [items, t]);

  const triggerWorkspace = compact || open || ungroupedActive || loading ? null : current;
  const triggerMenuOpen =
    triggerWorkspace !== null && menuWorkspaceId === triggerWorkspace.workspaceId;
  const triggerActionActive = triggerWorkspace !== null && (triggerHover || triggerMenuOpen);

  return {
    open,
    setOpen,
    setHoverId,
    triggerAreaRef,
    markPointerInPicker,
    triggerHover,
    setTriggerHover,
    setFrozenOrder,
    currentId,
    byId,
    options,
    valueNodes,
    triggerTooltip:
      ungroupedActive
        ? ungroupedLabel
        : current === null
          ? ''
          : (tooltips.get(current.workspaceId) ?? ''),
    revealId,
    triggerWorkspace,
    triggerMenuOpen,
    triggerActionActive,
  };
}
