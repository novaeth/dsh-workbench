type HoldOwnerState = { readonly sessionId: string };

type HoldBusyCode = 'already-held' | 'held-by-other';

type HoldMissCode = 'none' | 'not-owner';

interface HoldPhasedState extends HoldOwnerState {
  readonly phase: string;
}

type DebugRefusalCode = HoldBusyCode | HoldMissCode | 'already-paused' | 'already-debugging';

type RecordRefusalCode =
  | HoldBusyCode
  | HoldMissCode
  | 'already-recording'
  | 'not-armed'
  | 'not-recording';

export function holdBeginRefusalOf(state: HoldOwnerState | null, sessionId: string): HoldBusyCode | null {
  if (state === null) return null;
  return state.sessionId === sessionId ? 'already-held' : 'held-by-other';
}

export function holdAccessRefusalOf(state: HoldOwnerState | null, sessionId: string): HoldMissCode | null {
  if (state === null) return 'none';
  return state.sessionId === sessionId ? null : 'not-owner';
}

export function debugRefusalOf(
  state: HoldPhasedState | null,
  action: 'start' | 'pause' | 'resume' | 'stop',
  sessionId: string,
): DebugRefusalCode | null {
  if (action === 'start') return holdBeginRefusalOf(state, sessionId);
  const access = holdAccessRefusalOf(state, sessionId);
  if (access !== null) return access;
  if (state === null) return 'none';
  if (action === 'pause' && state.phase === 'paused') return 'already-paused';
  if (action === 'resume' && state.phase === 'debugging') return 'already-debugging';
  return null;
}

export function recordRefusalOf(
  state: HoldPhasedState | null,
  action: 'start' | 'started' | 'finished' | 'read' | 'stop',
  sessionId: string,
): RecordRefusalCode | null {
  if (action === 'start') {
    if (state === null || state.phase === 'finished') return null;
    return state.sessionId === sessionId ? 'already-held' : 'held-by-other';
  }
  const access = holdAccessRefusalOf(state, sessionId);
  if (access !== null) return access;
  if (state === null) return 'none';
  if (action === 'read' || action === 'stop') return null;
  if (action === 'started') {
    if (state.phase === 'recording') return 'already-recording';
    if (state.phase !== 'armed') return 'not-armed';
    return null;
  }
  return state.phase === 'recording' ? null : 'not-recording';
}
