import type { LongTaskDot, ShellLongTaskRow } from '@dsh-workbench/shared';
import type { StateDotState } from '@deepseek-ai/dsh-client-ui-primitives';
import {
  LONG_TASK_GROUP_ORDER,
  longTaskDot,
  longTaskGroupOf,
  longTaskIsLive,
  type LongTaskGroup,
} from '@dsh-workbench/shared';
import { createLifetime, type TimerFns } from '@/kernel/client/store-kit';

export const ACK_DWELL_MS = 1500;

export type LongTaskDotState = Extract<StateDotState, LongTaskDot>;

export interface LongTaskFooterModel {
  readonly waiting: boolean;
  readonly dominant: LongTaskGroup | null;
  readonly badgeTone: 'problem' | 'warning';
  readonly dotState: StateDotState;
  readonly grouped: Readonly<Record<LongTaskGroup, readonly ShellLongTaskRow[]>>;
  readonly presentGroups: readonly LongTaskGroup[];
  readonly showChips: boolean;
  readonly activeFilter: LongTaskGroup | null;
  readonly visibleGroups: readonly LongTaskGroup[];
}

export function ackableLongTaskRows(rows: readonly ShellLongTaskRow[]): ShellLongTaskRow[] {
  return rows.filter((row) => !longTaskIsLive(row.status) && row.seen !== true);
}

export function footerModelOf(
  rows: readonly ShellLongTaskRow[],
  filter: LongTaskGroup | null,
): LongTaskFooterModel {
  const waiting = rows.some((row) => row.status === 'needs-human');
  const dominant: LongTaskGroup | null = waiting
    ? 'needs'
    : rows.some((row) => row.status === 'failed')
      ? 'problem'
      : null;
  const states = rows
    .filter((row) => longTaskIsLive(row.status) || row.seen !== true)
    .map((row) => longTaskDot(row.status));
  const dotState: LongTaskFooterModel['dotState'] = waiting
    ? 'warning'
    : states.includes('ongoing')
      ? 'ongoing'
      : states.includes('error')
        ? 'error'
        : states.includes('done')
          ? 'done'
          : 'idle';
  const grouped: Record<LongTaskGroup, ShellLongTaskRow[]> = {
    needs: [],
    running: [],
    problem: [],
    settled: [],
  };
  for (const row of rows) grouped[longTaskGroupOf(row.status)].push(row);
  const byWaiting = (a: ShellLongTaskRow, b: ShellLongTaskRow): number =>
    (a.at ?? a.startedAt ?? '').localeCompare(b.at ?? b.startedAt ?? '');
  const byRecent = (a: ShellLongTaskRow, b: ShellLongTaskRow): number =>
    (b.at ?? b.startedAt ?? '').localeCompare(a.at ?? a.startedAt ?? '');
  grouped.needs.sort(byWaiting);
  grouped.running.sort(byRecent);
  grouped.problem.sort(byRecent);
  grouped.settled.sort(byRecent);
  const presentGroups = LONG_TASK_GROUP_ORDER.filter((group) => grouped[group].length > 0);
  const activeFilter: LongTaskGroup | null =
    filter !== null && grouped[filter].length > 0 ? filter : null;
  return {
    waiting,
    dominant,
    badgeTone: dominant === 'problem' ? 'problem' : 'warning',
    dotState,
    grouped,
    presentGroups,
    showChips: presentGroups.length > 1,
    activeFilter,
    visibleGroups: activeFilter === null ? LONG_TASK_GROUP_ORDER : [activeFilter],
  };
}

export interface SeenDwellOptions {
  readonly clock: TimerFns;
  readonly dwellMs?: number | undefined;
  readonly onSeen: (row: ShellLongTaskRow) => void;
}

export interface SeenDwellController {
  setActive(active: boolean): void;
  noteVisible(id: string, visible: boolean): void;
  clearVisible(): void;
  update(rows: readonly ShellLongTaskRow[]): void;
  setOnSeen(onSeen: (row: ShellLongTaskRow) => void): void;
  dispose(): void;
}

export function seenDwellOf(options: SeenDwellOptions): SeenDwellController {
  const dwellMs = options.dwellMs ?? ACK_DWELL_MS;
  let active = false;
  const lifetime = createLifetime();
  let rows: readonly ShellLongTaskRow[] = [];
  let onSeen = options.onSeen;
  const visible = new Set<string>();
  const timers = new Map<string, unknown>();
  const clearTimers = (): void => {
    for (const handle of timers.values()) options.clock.clearTimeout(handle);
    timers.clear();
  };
  const sync = (): void => {
    clearTimers();
    if (lifetime.disposed || !active) return;
    for (const row of ackableLongTaskRows(rows)) {
      if (!visible.has(row.id)) continue;
      timers.set(
        row.id,
        options.clock.setTimeout(() => {
          timers.delete(row.id);
          if (!lifetime.disposed && active) onSeen(row);
        }, dwellMs),
      );
    }
  };
  lifetime.onDispose(() => {
    active = false;
    visible.clear();
    clearTimers();
  });
  return {
    setActive(next) {
      if (lifetime.disposed || active === next) return;
      active = next;
      if (!active) visible.clear();
      sync();
    },
    noteVisible(id, on) {
      if (lifetime.disposed || visible.has(id) === on) return;
      if (on) visible.add(id);
      else visible.delete(id);
      sync();
    },
    clearVisible() {
      if (lifetime.disposed || visible.size === 0) return;
      visible.clear();
      sync();
    },
    update(nextRows) {
      rows = nextRows;
      sync();
    },
    setOnSeen(next) {
      onSeen = next;
    },
    dispose() {
      lifetime.dispose();
    },
  };
}
