import type { EnvironmentView, Translate, WorkspaceView } from '@dsh-workbench/shared';
import { DEFAULT_WORKSPACE_TITLE } from '@dsh-workbench/shared';
import { attentionListRank, type Attention, type WorkspaceAttention } from '@/modules/sessions';
import { workshopStateOf } from '@/shared/api/workshop-state';
import {
  basenameOf,
  displayNameOf,
  matchWorkspaces,
  workspaceTooltipOf,
  type WorkspaceDisplayName,
} from './workspace-name';

export interface WorkspacePickerOrder {
  readonly attention: ReadonlyMap<string, WorkspaceAttention>;
  readonly recency: ReadonlyMap<string, number>;
}

export interface WorkspacePickerState {
  readonly open: boolean;
  readonly hoverId: string | null;
  readonly triggerHover: boolean;
  readonly frozenOrder: WorkspacePickerOrder | null;
  readonly seenPickerClose: number;
}

export type WorkspacePickerIntent =
  | { readonly type: 'open-change'; readonly open: boolean; readonly order: WorkspacePickerOrder }
  | { readonly type: 'hover'; readonly hoverId: string | null }
  | { readonly type: 'trigger-hover'; readonly triggerHover: boolean }
  | { readonly type: 'picker-close'; readonly pickerClose: number };

export interface WorkspacePickerUngrouped {
  readonly id: string;
  readonly label: string;
  readonly present: boolean;
  readonly active: boolean;
}

export type WorkspacePickerRowKind = 'workspace' | 'ungrouped';

export interface WorkspacePickerRow {
  readonly value: string;
  readonly group?: string | undefined;
  readonly workspaceId: string;
  readonly kind: WorkspacePickerRowKind;
  readonly attention: WorkspaceAttention | null;
  readonly label: WorkspaceDisplayName;
  readonly tooltip: string;
  readonly current: boolean;
  readonly reveal: boolean;
  readonly actionVisible: boolean;
  readonly menuOpen: boolean;
}

export interface WorkspacePickerTrigger {
  readonly workspace: WorkspaceView | null;
  readonly menuOpen: boolean;
  readonly actionActive: boolean;
  readonly tooltip: string;
  readonly contextMenu: boolean;
}

export interface WorkspacePickerSceneInput {
  readonly state: WorkspacePickerState;
  readonly items: readonly WorkspaceView[];
  readonly current: WorkspaceView | null;
  readonly attention: Attention;
  readonly recency: ReadonlyMap<string, number>;
  readonly environments?: readonly EnvironmentView[] | undefined;
  readonly compact?: boolean | undefined;
  readonly loading?: boolean | undefined;
  readonly t: Translate;
  readonly menuWorkspaceId: string | null;
  readonly ungrouped?: WorkspacePickerUngrouped | undefined;
}

export interface WorkspacePickerScene {
  readonly open: boolean;
  readonly currentId: string;
  readonly rows: readonly WorkspacePickerRow[];
  readonly revealId: string | null;
  readonly valueLabels: ReadonlyMap<string, WorkspaceDisplayName>;
  readonly trigger: WorkspacePickerTrigger;
  readonly matches: (value: string, query: string) => boolean;
}

type WorkspaceSectionId = 'workspaces' | 'defaultWorkspace' | 'workshop';

interface WorkspaceSectionPlan {
  readonly id: WorkspaceSectionId;
  readonly heading: string | null;
  readonly items: readonly WorkspaceView[];
}

interface WorkspaceHeadings {
  readonly workspaces: string;
  readonly defaultWorkspace: string;
  readonly workshop: string;
}

interface WorkspaceSectionOrdering {
  readonly rankOf: (workspace: WorkspaceView) => number;
  readonly recencyOf: (workspace: WorkspaceView) => number;
  readonly environments: readonly EnvironmentView[];
}

const FLOATING_RANK = 0;

const HEADINGS_MIN_ITEMS = 4;

function isDefaultWorkspace(workspace: WorkspaceView): boolean {
  return workspace.title === DEFAULT_WORKSPACE_TITLE || basenameOf(workspace.path) === DEFAULT_WORKSPACE_TITLE;
}

function orderedWorkspaces(
  rows: readonly WorkspaceView[],
  ordering: WorkspaceSectionOrdering,
): readonly WorkspaceView[] {
  const position = new Map(rows.map((row, at) => [row, at]));
  return [...rows].sort(
    (left, right) =>
      ordering.rankOf(left) - ordering.rankOf(right) ||
      ordering.recencyOf(right) - ordering.recencyOf(left) ||
      (position.get(left) ?? 0) - (position.get(right) ?? 0),
  );
}

function workspaceSections(
  items: readonly WorkspaceView[],
  headings: WorkspaceHeadings,
  ordering: WorkspaceSectionOrdering,
): readonly WorkspaceSectionPlan[] {
  const workspaces: WorkspaceView[] = [];
  const defaults: WorkspaceView[] = [];
  const workshop: WorkspaceView[] = [];
  for (const item of items) {
    if (workshopStateOf(item, ordering.environments) !== 'none') workshop.push(item);
    else if (isDefaultWorkspace(item)) defaults.push(item);
    else workspaces.push(item);
  }
  const special = defaults.length > 0 || workshop.length > 0;
  const groups: readonly { readonly id: WorkspaceSectionId; readonly heading: string | null; readonly rows: readonly WorkspaceView[] }[] = [
    { id: 'workspaces', heading: special ? headings.workspaces : null, rows: workspaces },
    { id: 'defaultWorkspace', heading: headings.defaultWorkspace, rows: defaults },
    { id: 'workshop', heading: headings.workshop, rows: workshop },
  ];
  const sections: WorkspaceSectionPlan[] = groups
    .filter((group) => group.rows.length > 0)
    .map((group) => ({
      id: group.id,
      heading: group.heading,
      items: orderedWorkspaces(group.rows, ordering),
    }));
  const titled =
    items.length >= HEADINGS_MIN_ITEMS && sections.length > 1
      ? sections
      : sections.map((section) => ({ ...section, heading: null }));
  const sectionRank = (section: WorkspaceSectionPlan): number =>
    Math.min(...section.items.map((item) => ordering.rankOf(item)));
  const floating = titled.filter((section) => sectionRank(section) === FLOATING_RANK);
  const rest = titled.filter((section) => sectionRank(section) !== FLOATING_RANK);
  return [...floating, ...rest];
}

function topRankedOf(
  sections: readonly WorkspaceSectionPlan[],
  rankOf: (workspace: WorkspaceView) => number,
): WorkspaceView | null {
  let best = Number.POSITIVE_INFINITY;
  for (const section of sections) {
    for (const item of section.items) best = Math.min(best, rankOf(item));
  }
  if (best === Number.POSITIVE_INFINITY) return null;
  for (const section of sections) {
    for (const item of section.items) {
      if (rankOf(item) === best) return item;
    }
  }
  return null;
}

function revealTargetOf(
  sections: readonly WorkspaceSectionPlan[],
  rankOf: (workspace: WorkspaceView) => number,
  current: WorkspaceView | null,
): WorkspaceView | null {
  return topRankedOf(sections, rankOf) ?? current;
}

export function workspacePickerInitialState(pickerClose: number): WorkspacePickerState {
  return {
    open: false,
    hoverId: null,
    triggerHover: false,
    frozenOrder: null,
    seenPickerClose: pickerClose,
  };
}

export function workspacePickerReduce(
  state: WorkspacePickerState,
  intent: WorkspacePickerIntent,
): WorkspacePickerState {
  if (intent.type === 'open-change') {
    if (state.open === intent.open) return state;
    return { ...state, open: intent.open, frozenOrder: intent.open ? intent.order : null };
  }
  if (intent.type === 'hover') {
    if (state.hoverId === intent.hoverId) return state;
    return { ...state, hoverId: intent.hoverId };
  }
  if (intent.type === 'trigger-hover') {
    if (state.triggerHover === intent.triggerHover) return state;
    return { ...state, triggerHover: intent.triggerHover };
  }
  if (state.seenPickerClose === intent.pickerClose) return state;
  return { ...state, seenPickerClose: intent.pickerClose, open: false, frozenOrder: null };
}

export function workspacePickerSceneOf(input: WorkspacePickerSceneInput): WorkspacePickerScene {
  const {
    state,
    items,
    current,
    attention,
    recency,
    environments = [],
    compact = false,
    loading = false,
    t,
    menuWorkspaceId,
    ungrouped,
  } = input;
  const ungroupedPresent = ungrouped?.present === true;
  const ungroupedActive = ungrouped?.active === true;
  const ungroupedId = ungrouped?.id ?? '';
  const ungroupedLabel = ungrouped?.label ?? '';
  const currentId = ungroupedActive ? ungroupedId : (current?.workspaceId ?? '');
  const ordering = state.frozenOrder ?? { attention: attention.byWorkspace, recency };
  const byId = new Map(items.map((workspace) => [workspace.workspaceId, workspace]));
  const defaultName = t('project.group.defaultWorkspace');
  const labels = new Map(
    items.map((workspace) => [workspace.workspaceId, displayNameOf(workspace, defaultName)]),
  );
  const tooltips = new Map(
    items.map((workspace) => [workspace.workspaceId, workspaceTooltipOf(workspace, environments, t)]),
  );
  const sections = workspaceSections(
    items,
    {
      workspaces: t('project.group.workspaces'),
      defaultWorkspace: t('project.group.other'),
      workshop: t('project.group.workshop'),
    },
    {
      rankOf: (workspace) => attentionListRank(ordering.attention.get(workspace.workspaceId)),
      recencyOf: (workspace) => ordering.recency.get(workspace.workspaceId) ?? 0,
      environments,
    },
  );
  let revealId: string | null;
  if (ungroupedActive) {
    revealId = ungroupedId;
  } else {
    const revealRankOf = (workspace: WorkspaceView): number => {
      const own = ordering.attention.get(workspace.workspaceId);
      if (own === undefined || own.severity === 'ongoing') return Number.POSITIVE_INFINITY;
      return attentionListRank(own);
    };
    revealId = revealTargetOf(sections, revealRankOf, current)?.workspaceId ?? null;
  }
  const rows: WorkspacePickerRow[] = [];
  const rowOf = (workspace: WorkspaceView, group: string | undefined): WorkspacePickerRow => {
    const workspaceId = workspace.workspaceId;
    const own = attention.byWorkspace.get(workspaceId) ?? null;
    return {
      value: workspaceId,
      group,
      workspaceId,
      kind: 'workspace',
      attention: own,
      label: labels.get(workspaceId) ?? { dir: workspace.path, name: '' },
      tooltip: tooltips.get(workspaceId) ?? '',
      current: workspaceId === currentId,
      reveal: workspaceId === revealId,
      actionVisible: state.hoverId === workspaceId || menuWorkspaceId === workspaceId,
      menuOpen: menuWorkspaceId === workspaceId,
    };
  };
  const ungroupedRow = (group: string | undefined): WorkspacePickerRow => ({
    value: ungroupedId,
    group,
    workspaceId: ungroupedId,
    kind: 'ungrouped',
    attention: null,
    label: { dir: ungroupedLabel, name: '' },
    tooltip: '',
    current: ungroupedId === currentId,
    reveal: ungroupedId === revealId,
    actionVisible: false,
    menuOpen: false,
  });
  for (const section of sections) {
    const group = section.heading ?? undefined;
    for (const workspace of section.items) rows.push(rowOf(workspace, group));
    if (ungroupedPresent && section.id === 'defaultWorkspace') rows.push(ungroupedRow(group));
  }
  if (ungroupedPresent && !sections.some((section) => section.id === 'defaultWorkspace')) {
    rows.push(ungroupedRow(undefined));
  }
  const triggerWorkspace = compact || state.open || ungroupedActive || loading ? null : current;
  const triggerMenuOpen = triggerWorkspace !== null && menuWorkspaceId === triggerWorkspace.workspaceId;
  const triggerActionActive = triggerWorkspace !== null && (state.triggerHover || triggerMenuOpen);
  const contextMenu = !(compact || loading || ungroupedActive);
  const matches = (value: string, query: string): boolean => {
    if (ungroupedPresent && value === ungroupedId) {
      return ungroupedLabel.toLowerCase().includes(query.trim().toLowerCase());
    }
    const workspace = byId.get(value);
    return (
      workspace !== undefined &&
      matchWorkspaces([workspace], query, environments, defaultName).length > 0
    );
  };
  return {
    open: state.open,
    currentId,
    rows,
    revealId,
    valueLabels: labels,
    trigger: {
      workspace: triggerWorkspace,
      menuOpen: triggerMenuOpen,
      actionActive: triggerActionActive,
      tooltip: ungroupedActive
        ? ungroupedLabel
        : current === null
          ? ''
          : (tooltips.get(current.workspaceId) ?? ''),
      contextMenu,
    },
    matches,
  };
}
