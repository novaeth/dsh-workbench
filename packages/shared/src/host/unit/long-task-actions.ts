import { longTaskStageById, type LongTaskTreeStatus } from '../../contract/long-task/tree.js';
import {
  missingRequiredFieldsOf,
  type PresentationInterventionField,
} from '../../contract/long-task/presentation.js';
import type { HumanWaitProbeResult } from '../../contract/long-task/wait.js';
import type { LongTaskStage, LongTaskStageWait } from '../../contract/long-task/tree.js';
import type { LongTaskTreeRuns } from './long-task-host.js';
import { systemTimers } from '../../lib/timers.js';

type LongTaskWaitFailure =
  | { readonly kind: 'missing-id' }
  | { readonly kind: 'missing-stage-id' }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'missing-stage' }
  | { readonly kind: 'stopping' }
  | { readonly kind: 'settled'; readonly status: LongTaskTreeStatus }
  | { readonly kind: 'not-waiting' };

export type LongTaskAnswerOutcome =
  | LongTaskWaitFailure
  | { readonly kind: 'answered' }
  | { readonly kind: 'not-answerable' }
  | { readonly kind: 'no-fields' }
  | { readonly kind: 'missing-fields'; readonly fields: readonly PresentationInterventionField[] }
  | { readonly kind: 'not-answered' };

export type LongTaskConfirmOutcome =
  | LongTaskWaitFailure
  | { readonly kind: 'confirmed' }
  | { readonly kind: 'not-confirmable-no-wait' }
  | { readonly kind: 'not-confirmable-fields' }
  | { readonly kind: 'not-confirmable-handler' }
  | { readonly kind: 'not-confirmed' };

export type LongTaskRecheckOutcome =
  | LongTaskConfirmOutcome
  | { readonly kind: 'probed'; readonly result: HumanWaitProbeResult }
  | { readonly kind: 'probe-missing' }
  | { readonly kind: 'probe-failed' }
  | { readonly kind: 'not-resumable' }
  | { readonly kind: 'rechecked' }
  | { readonly kind: 'not-rechecked' };

export type LongTaskSeenOutcome =
  | { readonly kind: 'seen' }
  | { readonly kind: 'missing-id' }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'not-settled' };

function stringValuesOf(raw: unknown): Readonly<Record<string, string>> {
  if (typeof raw !== 'object' || raw === null) return {};
  const values: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string') values[key] = value;
  }
  return values;
}

function recheckCapOf(wait: LongTaskStageWait): number {
  return Math.max(500, Math.min(5000, wait.timeoutMs - 250));
}

async function probeWithin(
  probe: HumanWaitProbeResult | Promise<HumanWaitProbeResult>,
  capMs: number,
): Promise<HumanWaitProbeResult | null> {
  let timer: unknown | undefined;
  try {
    const timeout = new Promise<null>((resolve) => {
      timer = systemTimers.setTimeout(() => resolve(null), capMs);
    });
    return await Promise.race([Promise.resolve(probe), timeout]);
  } finally {
    if (timer !== undefined) systemTimers.clearTimeout(timer);
  }
}

function probeStartOf(
  runs: LongTaskTreeRuns,
  id: string,
  stageId: string,
): { readonly ok: true; readonly probe: HumanWaitProbeResult | Promise<HumanWaitProbeResult> | null } | { readonly ok: false } {
  try {
    return { ok: true, probe: runs.probe?.(id, stageId) ?? null };
  } catch {
    return { ok: false };
  }
}

async function probeResultOf(
  probe: HumanWaitProbeResult | Promise<HumanWaitProbeResult>,
  capMs: number,
): Promise<{ readonly ok: true; readonly result: HumanWaitProbeResult | null } | { readonly ok: false }> {
  try {
    return { ok: true, result: await probeWithin(probe, capMs) };
  } catch {
    return { ok: false };
  }
}

function waitingOf(
  runs: LongTaskTreeRuns,
  id: string,
  stageId: string,
): { readonly id: string; readonly stageId: string; readonly stage: LongTaskStage } | LongTaskWaitFailure {
  if (id.trim() === '') return { kind: 'missing-id' };
  if (stageId.trim() === '') return { kind: 'missing-stage-id' };
  const snapshot = runs.snapshot(id);
  if (snapshot === null) return { kind: 'not-found' };
  const stage = longTaskStageById(snapshot.stages, stageId);
  if (stage === null) return { kind: 'missing-stage' };
  if (snapshot.status === 'stopping') return { kind: 'stopping' };
  if (snapshot.status === 'ok' || snapshot.status === 'stopped') {
    return { kind: 'settled', status: snapshot.status };
  }
  if (stage.state !== 'waiting') return { kind: 'not-waiting' };
  return { id, stageId, stage };
}

export function answerLongTaskOf(input: {
  readonly runs: LongTaskTreeRuns;
  readonly id: string;
  readonly stageId: string;
  readonly values: unknown;
}): LongTaskAnswerOutcome {
  const { runs, id, stageId, values } = input;
  const got = waitingOf(runs, id, stageId);
  if ('kind' in got) return got;
  const stage = got.stage;
  if (stage.answerable !== true) return { kind: 'not-answerable' };
  const fields = stage.intervention?.fields ?? [];
  if (fields.length === 0) return { kind: 'no-fields' };
  const filled = stringValuesOf(values);
  const missing = missingRequiredFieldsOf(fields, filled);
  if (missing.length > 0) return { kind: 'missing-fields', fields: missing };
  if (runs.answer(got.id, got.stageId, filled) !== true) return { kind: 'not-answered' };
  return { kind: 'answered' };
}

async function checkLongTaskOf(input: {
  readonly runs: LongTaskTreeRuns;
  readonly id: string;
  readonly stageId: string;
}): Promise<LongTaskRecheckOutcome> {
  const got = waitingOf(input.runs, input.id, input.stageId);
  if ('kind' in got) return got;
  const stage = got.stage;
  const wait = stage.wait;
  if (wait !== undefined) {
    const started = probeStartOf(input.runs, got.id, got.stageId);
    if (!started.ok) return { kind: 'probe-failed' };
    if (started.probe === null) return { kind: 'probe-missing' };
    const checked = await probeResultOf(started.probe, recheckCapOf(wait));
    if (!checked.ok) return { kind: 'probe-failed' };
    return { kind: 'probed', result: checked.result ?? 'checking' };
  }
  if (stage.resumable !== true) return { kind: 'not-resumable' };
  return input.runs.recheck(got.id, got.stageId) ? { kind: 'rechecked' } : { kind: 'not-rechecked' };
}

export function confirmLongTaskOf(input: {
  readonly runs: LongTaskTreeRuns;
  readonly id: string;
  readonly stageId: string;
}): LongTaskConfirmOutcome {
  const got = waitingOf(input.runs, input.id, input.stageId);
  if ('kind' in got) return got;
  const stage = got.stage;
  if (stage.wait === undefined) return { kind: 'not-confirmable-no-wait' };
  if ((stage.intervention?.fields ?? []).length > 0) return { kind: 'not-confirmable-fields' };
  if (input.runs.confirm === undefined) return { kind: 'not-confirmable-handler' };
  return input.runs.confirm(got.id, got.stageId) ? { kind: 'confirmed' } : { kind: 'not-confirmed' };
}

export async function recheckLongTaskOf(input: {
  readonly runs: LongTaskTreeRuns;
  readonly id: string;
  readonly stageId: string;
  readonly intent: 'check' | 'confirm';
}): Promise<LongTaskRecheckOutcome> {
  if (input.intent === 'confirm') {
    return confirmLongTaskOf({ runs: input.runs, id: input.id, stageId: input.stageId });
  }
  return checkLongTaskOf(input);
}

export function seenLongTaskOf(input: {
  readonly runs: LongTaskTreeRuns;
  readonly id: string;
}): LongTaskSeenOutcome {
  if (input.id.trim() === '') return { kind: 'missing-id' };
  if (input.runs.snapshot(input.id) === null) return { kind: 'not-found' };
  return input.runs.seen(input.id) ? { kind: 'seen' } : { kind: 'not-settled' };
}
