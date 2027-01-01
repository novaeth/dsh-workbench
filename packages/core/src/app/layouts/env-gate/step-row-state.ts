export interface StepRowView {
  readonly status: string;
  readonly expandable: boolean;
}

export interface StepRowState {
  readonly status: string;
  readonly expandable: boolean;
  readonly expanded: boolean;
  readonly follow: boolean;
}

export const STEP_ROW_INITIAL: StepRowState = {
  status: '',
  expandable: false,
  expanded: false,
  follow: true,
};

export interface StepRowStep {
  readonly state: StepRowState;
  readonly statusChanged: boolean;
  readonly scrollTo: 'top' | 'bottom' | null;
}

export function stepRowStepOf(previous: StepRowState, view: StepRowView): StepRowStep {
  const statusChanged = previous.status !== view.status;
  let next: StepRowState = { ...previous, status: view.status, expandable: view.expandable };
  if (!view.expandable) next = { ...next, expanded: false };
  const autoOpened = view.status === 'failed' && previous.status !== 'failed' && view.expandable;
  if (autoOpened) next = { ...next, expanded: true, follow: false };
  const scrollTo =
    next.expanded && next.follow ? 'bottom' : autoOpened ? 'top' : null;
  return { state: next, statusChanged, scrollTo };
}

export function toggledStepRow(state: StepRowState): StepRowState {
  if (!state.expandable) return state;
  const expanded = !state.expanded;
  return { ...state, expanded, follow: expanded ? true : state.follow };
}

export function followedStepRow(state: StepRowState, atBottom: boolean): StepRowState {
  if (state.follow === atBottom) return state;
  return { ...state, follow: atBottom };
}
