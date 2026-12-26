import { createElement as h, useEffect, useMemo, useRef, useState } from 'react';
import type { EnvironmentView, ReactNode, Translate, WorkspaceView } from '@dsh-workbench/shared';
import { attentionListRank, type Attention, type WorkspaceAttention } from '@/modules/sessions';
import type { WorkspaceMenuOpen } from '../workspace/WorkspaceRowAction';
import styles from '../workspace/ProjectSwitcher.module.css';
import { displayNameOf, workspaceTooltipOf } from './workspace-name';
import { workspaceSections, revealTargetOf } from './workspace-groups';
import { workspaceOptions } from './workspace-items';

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
  readonly t: Translate;
  readonly menuWorkspaceId: string | null;
  readonly openWorkspaceMenu: (workspace: WorkspaceView, open: WorkspaceMenuOpen) => void;
}

export function useProjectSwitcherState({
  items,
  current,
  attention,
  recency,
  environments = [],
  compact = false,
  t,
  menuWorkspaceId,
  openWorkspaceMenu,
}: ProjectSwitcherStateInput) {
  const [open, setOpen] = useState(false);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [triggerHover, setTriggerHover] = useState(false);
  const [frozenOrder, setFrozenOrder] = useState<WorkspaceOrderSnapshot | null>(null);
  const [deleting, setDeleting] = useState<WorkspaceView | null>(null);
  const triggerAreaRef = useRef<HTMLDivElement | null>(null);
  const previousMenu = useRef<string | null>(null);

  useEffect(() => {
    if (open) return;
    setTriggerHover(triggerAreaRef.current?.matches(':hover') ?? false);
    setHoverId(null);
  }, [open]);

  useEffect(() => {
    if (previousMenu.current !== null && menuWorkspaceId === null) setOpen(false);
    previousMenu.current = menuWorkspaceId;
  }, [menuWorkspaceId]);

  const currentId = current?.workspaceId ?? '';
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
    const rankOf = (workspace: WorkspaceView): number => {
      const own = ordering.attention.get(workspace.workspaceId);
      if (own === undefined || own.severity === 'ongoing') return Number.POSITIVE_INFINITY;
      return attentionListRank(own);
    };
    return revealTargetOf(sections, rankOf, current)?.workspaceId ?? null;
  }, [sections, ordering.attention, current]);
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
      }),
    [sections, currentId, revealId, hoverId, menuWorkspaceId, t, attention.byWorkspace, tooltips, openWorkspaceMenu],
  );
  const valueNodes = useMemo(() => {
    const out = new Map<string, ReactNode>();
    for (const workspace of items) {
      const { dir, name } = displayNameOf(workspace);
      out.set(
        workspace.workspaceId,
        <span className={styles.triggerName}>
          <span className={styles.dir}>{dir}</span>
          {name === '' ? null : <span className={styles.name}>{name}</span>}
        </span>,
      );
    }
    return out;
  }, [items]);

  const triggerWorkspace = compact || open ? null : current;
  const triggerMenuOpen =
    triggerWorkspace !== null && menuWorkspaceId === triggerWorkspace.workspaceId;
  const triggerActionActive = triggerWorkspace !== null && (triggerHover || triggerMenuOpen);

  return {
    open,
    setOpen,
    setHoverId,
    triggerAreaRef,
    triggerHover,
    setTriggerHover,
    setFrozenOrder,
    currentId,
    byId,
    options,
    valueNodes,
    triggerTooltip: current === null ? '' : (tooltips.get(current.workspaceId) ?? ''),
    revealId,
    deleting,
    setDeleting,
    triggerWorkspace,
    triggerMenuOpen,
    triggerActionActive,
  };
}
