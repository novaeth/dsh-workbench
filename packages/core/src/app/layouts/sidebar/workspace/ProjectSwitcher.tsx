import { Fragment, createElement as h } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import type {
  EnvironmentView,
  SelectFieldOption,
  SnapshotSelectorHook,
  Translate,
  WorkspaceView,
} from '@dsh-workbench/shared';
import type { Attention } from '@/modules/sessions';
import styles from './ProjectSwitcher.module.css';
import { SelectField, cx } from '@dsh-workbench/shared';
import { IconFolderCloseRegular, IconPlusOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import { Tip } from '@/shared/components/Tip';
import { WorkspaceAttentionDot } from './WorkspaceAttentionDot';
import { WorkspaceAttentionTag } from './WorkspaceAttentionTag';
import { WorkspaceRowAction, type WorkspaceMenuOpen } from './WorkspaceRowAction';
import { WorkspaceDeleteDialog } from './WorkspaceDeleteDialog';
import { matchWorkspaces } from '../workspace-state/workspace-name';
import { useProjectSwitcherState } from '../workspace-state/use-project-switcher-state';
import { WorkspaceMenu } from '../workspace-menu/WorkspaceMenu';
import type {
  WorkspaceMenuSelection,
  WorkspaceMenuState,
} from '../workspace-menu/workspace-menu';

export interface ProjectSwitcherProps {
  items: readonly WorkspaceView[];
  current: WorkspaceView | null;
  attention: Attention;
  recency: ReadonlyMap<string, number>;
  environments?: readonly EnvironmentView[] | undefined;
  compact?: boolean;
  embedded?: boolean;
  onPick: (workspaceId: string) => void;
  onAdd: () => void;
  openWorkspaceMenu: (workspace: WorkspaceView, open: WorkspaceMenuOpen) => void;
  deleteWorkspace: (workspaceId: string) => Promise<boolean>;
  canDeleteWorkspace: (workspaceId: string) => boolean;
  closeWorkspaceMenu: () => void;
  selectWorkspaceMenu: (id: string) => WorkspaceMenuSelection;
  useWorkspaceMenu: SnapshotSelectorHook<WorkspaceMenuState>;
  t: Translate;
}

function contextMenuAt(
  current: WorkspaceView | null,
  event: ReactMouseEvent<HTMLDivElement>,
  openWorkspaceMenu: (workspace: WorkspaceView, open: WorkspaceMenuOpen) => void,
): void {
  if (current === null) return;
  const node = event.target;
  if (node instanceof Element && node.closest('[role="menu"]') !== null) return;
  event.preventDefault();
  event.stopPropagation();
  openWorkspaceMenu(current, {
    point: { x: event.clientX, y: event.clientY },
    align: 'start',
    mode: 'open',
  });
}

export function ProjectSwitcher(props: ProjectSwitcherProps) {
  const {
    items,
    current,
    attention,
    recency,
    environments = [],
    compact = false,
    embedded = false,
    onPick,
    onAdd,
    openWorkspaceMenu,
    deleteWorkspace,
    canDeleteWorkspace,
    closeWorkspaceMenu,
    selectWorkspaceMenu,
    useWorkspaceMenu,
    t,
  } = props;
  const menu = useWorkspaceMenu((state) => state);
  const menuWorkspaceId =
    menu.target?.kind === 'workspace' ? menu.target.value.workspaceId : null;
  const {
    open,
    setOpen,
    setTriggerHover,
    setFrozenOrder,
    triggerAreaRef,
    currentId,
    byId,
    options,
    valueNodes,
    triggerTooltip,
    revealId,
    deleting,
    setDeleting,
    triggerWorkspace,
    triggerMenuOpen,
    triggerActionActive,
  } = useProjectSwitcherState({
    items,
    current,
    attention,
    recency,
    environments,
    compact,
    t,
    menuWorkspaceId,
    openWorkspaceMenu,
  });

  return (
    <div className={cx(styles.root, embedded && styles.embedded, compact && styles.rail)}>
      <div
        ref={triggerAreaRef}
        className={cx(styles.triggerArea, triggerActionActive && styles.triggerAreaActive)}
        onPointerEnter={compact ? undefined : () => setTriggerHover(true)}
        onPointerLeave={compact ? undefined : () => setTriggerHover(false)}
        onContextMenu={
          compact ? undefined : (event) => contextMenuAt(current, event, openWorkspaceMenu)
        }
      >
        <SelectField
          value={currentId}
          options={options}
          onChange={onPick}
          open={open}
          onOpenChange={(next) => {
            setFrozenOrder(next ? { attention: attention.byWorkspace, recency } : null);
            setOpen(next);
          }}
          initialSelectedId={revealId}
          icon={
            <Tip label={triggerTooltip} disabled={current === null}>
              <span className={styles.glyphBox}>
                <span className={cx(styles.glyph, styles.glyphActive)}>
                  <IconFolderCloseRegular size={16} />
                  {compact ? (
                    <WorkspaceAttentionDot attention={attention.overall} t={t} variant="overlay" tip />
                  ) : null}
                </span>
              </span>
            </Tip>
          }
          renderValue={
            compact
              ? undefined
              : (option: SelectFieldOption | undefined) => (
                  <Fragment>
                    {option === undefined ? t('project.none') : (valueNodes.get(option.value) ?? option.label)}
                    <WorkspaceAttentionTag attention={attention.elsewhere} t={t} />
                  </Fragment>
                )
          }
          placeholder={t('project.none')}
          variant="ghost"
          iconOnly={compact}
          chevronHidden={triggerActionActive}
          search={!compact}
          ariaLabel={t('project.label')}
          searchLabel={t('project.search.label')}
          searchPlaceholder={t('project.search.placeholder')}
          emptyText={(query) => t('project.search.empty', { query: query.trim() })}
          filter={(option, query) => {
            const workspace = byId.get(option.value);
            return workspace !== undefined && matchWorkspaces([workspace], query, environments).length > 0;
          }}
          footer={{ label: t('project.add'), icon: <IconPlusOutlineRegular size={14} /> }}
          onFooter={onAdd}
        />
        {triggerWorkspace === null ? null : (
          <span className={styles.triggerAction}>
            <WorkspaceRowAction
              workspace={triggerWorkspace}
              t={t}
              menuOpen={triggerMenuOpen}
              onMenu={(next) => openWorkspaceMenu(triggerWorkspace, next)}
            />
          </span>
        )}
      </div>
      {deleting === null ? null : (
        <WorkspaceDeleteDialog
          key={deleting.workspaceId}
          workspace={deleting}
          t={t}
          onClose={() => setDeleting(null)}
          onConfirm={() => deleteWorkspace(deleting.workspaceId)}
        />
      )}
      <WorkspaceMenu
        useWorkspaceMenu={useWorkspaceMenu}
        select={selectWorkspaceMenu}
        onClose={closeWorkspaceMenu}
        onDelete={(workspaceId) => {
          const workspace = byId.get(workspaceId);
          if (workspace === undefined || !canDeleteWorkspace(workspaceId)) return;
          setOpen(false);
          setDeleting(workspace);
        }}
      />
    </div>
  );
}
