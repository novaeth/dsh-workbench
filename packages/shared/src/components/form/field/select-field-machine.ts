export interface SelectFieldMachineState {
  readonly open: boolean;
  readonly query: string;
  readonly cursor: number | null;
  readonly wasOpen: boolean;
  readonly closedByUs: boolean;
  readonly picked: boolean;
}

export const SELECT_FIELD_INITIAL_STATE: SelectFieldMachineState = {
  open: false,
  query: '',
  cursor: null,
  wasOpen: false,
  closedByUs: false,
  picked: false,
};

export type SelectFieldMachineEvent =
  | { readonly kind: 'set-open'; readonly open: boolean }
  | { readonly kind: 'sync-open' }
  | { readonly kind: 'close'; readonly picked: boolean }
  | { readonly kind: 'query'; readonly query: string }
  | { readonly kind: 'cursor'; readonly update: number | null | ((current: number | null) => number | null) }
  | { readonly kind: 'settle-close' };

export function selectFieldStateOf(
  state: SelectFieldMachineState,
  event: SelectFieldMachineEvent,
): SelectFieldMachineState {
  switch (event.kind) {
    case 'set-open':
      return event.open ? { ...state, open: true, wasOpen: true } : { ...state, open: false };
    case 'sync-open':
      return state.wasOpen ? state : { ...state, wasOpen: true };
    case 'close':
      return {
        ...state,
        open: false,
        closedByUs: true,
        picked: event.picked,
        query: '',
        cursor: null,
      };
    case 'query':
      return { ...state, query: event.query, cursor: null };
    case 'cursor':
      return {
        ...state,
        cursor: typeof event.update === 'function' ? event.update(state.cursor) : event.update,
      };
    case 'settle-close':
      return { ...state, wasOpen: false, closedByUs: false, picked: false };
  }
}

export interface SelectFieldCloseOutcome {
  readonly refocus: boolean;
  readonly state: SelectFieldMachineState;
}

export function selectFieldClosedOf(state: SelectFieldMachineState): SelectFieldCloseOutcome | null {
  if (!state.wasOpen) return null;
  return {
    refocus: state.closedByUs && !state.picked,
    state: selectFieldStateOf(state, { kind: 'settle-close' }),
  };
}
