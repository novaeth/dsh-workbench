import { now } from '../../runtime/time.js';

export type PanelCardPhase = 'idle' | 'loading' | 'ready' | 'error';


export interface PanelCardError {
  readonly code: string;
  readonly message: string;
}


export interface PanelCardRead {
  readonly unit: string;
  readonly route: string;
  readonly phase: PanelCardPhase;
  readonly at: number;
  readonly error?: PanelCardError;
}


export interface PanelCardCrash {
  readonly unit: string;
  readonly reason: string;
  readonly at: number;
  readonly count: number;
}


export interface PanelUnitReport {
  readonly unit: string;
  readonly at: number;
  readonly okAt: number | null;
  readonly cards: readonly PanelCardRead[];
  readonly crash?: PanelCardCrash;
}


export interface PanelWorkspaceReport {
  readonly workspace: string | null;
  readonly at: number;
  readonly units: readonly PanelUnitReport[];
}


export interface PanelCardsReport {
  readonly workspace: string;
  readonly cards: readonly PanelCardRead[];
}


export interface PanelCrashReport {
  readonly workspace: string;
  readonly unit: string;
  readonly reason: string;
  readonly at: number;
}


export interface PanelStateStore {
  cards(report: PanelCardsReport): void;
  crash(report: PanelCrashReport): void;
  snapshot(workspace: string | null): PanelWorkspaceReport;
}


export const PANEL_STATE_MAX_UNITS = 64;

export const PANEL_STATE_MAX_CARDS = 12;

export const PANEL_STATE_MAX_REPORTS = 32;

export const PANEL_STATE_CRASH_WINDOW_MS = 600000;

export const PANEL_STATE_MAX_TEXT = 2000;

const PHASES: readonly PanelCardPhase[] = ['idle', 'loading', 'ready', 'error'];

interface UnitEntry {
  at: number;
  cards: Map<string, PanelCardRead>;
  crash?: PanelCardCrash;
}

interface WorkspaceEntry {
  at: number;
  units: Map<string, UnitEntry>;
}


export type PanelParse<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly message: string };

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;
}

function textOf(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed;
}

function atOf(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value < 0) return null;
  return Math.trunc(value);
}

function errorOf(raw: unknown): PanelCardError | undefined {
  const record = asRecord(raw);
  if (record === undefined) return undefined;
  const code = textOf(record['code'], 120);
  const message = textOf(record['message'], PANEL_STATE_MAX_TEXT);
  if (code === '' && message === '') return undefined;
  return { code: code === '' ? 'unknown' : code, message };
}


function reportBaseOf(
  payload: unknown,
  workspaceMessage: string,
): { readonly ok: true; readonly record: Record<string, unknown>; readonly workspace: string } | { readonly ok: false; readonly message: string } {
  const record = asRecord(payload);
  if (record === undefined) return { ok: false, message: '请求体要是一个对象' };
  const workspace = textOf(record['workspace'], PANEL_STATE_MAX_TEXT);
  if (workspace === '') return { ok: false, message: workspaceMessage };
  return { ok: true, record, workspace };
}

export function parseCardsReport(payload: unknown): PanelParse<PanelCardsReport> {
  const base = reportBaseOf(payload, 'workspace 不能是空的 —— 面板按工作区存');
  if (!base.ok) return base;
  const { record, workspace } = base;
  const raw = record['cards'];
  if (!Array.isArray(raw)) return { ok: false, message: 'cards 要是一个数组' };
  const cards: PanelCardRead[] = [];
  for (const item of raw.slice(0, PANEL_STATE_MAX_REPORTS)) {
    const card = asRecord(item);
    if (card === undefined) continue;
    const unit = textOf(card['unit'], 200);
    const route = textOf(card['route'], 400);
    const phase = textOf(card['phase'], 20) as PanelCardPhase;
    const at = atOf(card['at']);
    if (unit === '' || route === '' || at === null || !PHASES.includes(phase)) continue;
    const error = errorOf(card['error']);
    cards.push({ unit, route, phase, at, ...(error === undefined ? {} : { error }) });
  }
  if (cards.length === 0) return { ok: false, message: 'cards 里没有一条能认的（unit / route / phase / at 都要有）' };
  return { ok: true, value: { workspace, cards } };
}


export function parseCrashReport(payload: unknown): PanelParse<PanelCrashReport> {
  const base = reportBaseOf(payload, 'workspace 不能是空的');
  if (!base.ok) return base;
  const { record, workspace } = base;
  const unit = textOf(record['unit'], 200);
  const reason = textOf(record['reason'], PANEL_STATE_MAX_TEXT);
  if (unit === '') return { ok: false, message: 'unit 不能是空的' };
  if (reason === '') return { ok: false, message: 'reason 不能是空的（没有原因的崩溃没法查）' };
  return { ok: true, value: { workspace, unit, reason, at: atOf(record['at']) ?? now() } };
}


export function createPanelStateStore(): PanelStateStore {
  const workspaces = new Map<string, WorkspaceEntry>();

  function trim(entry: Map<string, unknown>, max: number): void {
    while (entry.size > max) {
      const oldest = entry.keys().next();
      if (oldest.done === true) return;
      entry.delete(oldest.value);
    }
  }

  function workspaceEntryOf(workspace: string): WorkspaceEntry {
    const existing = workspaces.get(workspace);
    if (existing !== undefined) return existing;
    const created: WorkspaceEntry = { at: 0, units: new Map() };
    workspaces.set(workspace, created);
    trim(workspaces, PANEL_STATE_MAX_UNITS);
    return created;
  }

  function unitEntryOf(entry: WorkspaceEntry, unit: string): UnitEntry {
    const existing = entry.units.get(unit);
    if (existing !== undefined) return existing;
    const created: UnitEntry = { at: 0, cards: new Map() };
    entry.units.set(unit, created);
    return created;
  }

  return {
    cards(report) {
      const entry = workspaceEntryOf(report.workspace);
      for (const card of report.cards) {
        const unit = unitEntryOf(entry, card.unit);
        unit.cards.delete(card.route);
        unit.cards.set(card.route, card);
        trim(unit.cards, PANEL_STATE_MAX_CARDS);
        if (card.at > unit.at) unit.at = card.at;
        if (card.at > entry.at) entry.at = card.at;
      }
    },

    crash(report) {
      const entry = workspaceEntryOf(report.workspace);
      const unit = unitEntryOf(entry, report.unit);
      const previous = unit.crash;
      const counted =
        previous !== undefined &&
        previous.reason === report.reason &&
        report.at >= previous.at &&
        report.at - previous.at <= PANEL_STATE_CRASH_WINDOW_MS;
      unit.crash = { unit: report.unit, reason: report.reason, at: report.at, count: counted ? previous.count + 1 : 1 };
      if (report.at > unit.at) unit.at = report.at;
      if (report.at > entry.at) entry.at = report.at;
    },

    snapshot(workspace) {
      if (workspace === null) return { workspace: null, at: 0, units: [] };
      const entry = workspaces.get(workspace);
      if (entry === undefined) return { workspace, at: 0, units: [] };
      const units = [...entry.units.entries()].map(([unit, one]): PanelUnitReport => {
        const cards = [...one.cards.values()].sort((a, b) => a.route.localeCompare(b.route));
        const okAt = cards.reduce<number | null>(
          (best, card) => (card.phase === 'ready' && (best === null || card.at > best) ? card.at : best),
          null,
        );
        return { unit, at: one.at, okAt, cards, ...(one.crash === undefined ? {} : { crash: one.crash }) };
      });
      units.sort((a, b) => b.at - a.at || a.unit.localeCompare(b.unit));
      return { workspace, at: entry.at, units };
    },
  };
}
