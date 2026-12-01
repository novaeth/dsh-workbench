import { createElement as h, useCallback, useEffect, useId, useState } from 'react';
import type { ShellLongTaskRow, Translate } from '@dsh-workbench/shared';
import {
  LONG_TASK_GROUP_ORDER,
  answerRouteOf,
  longTaskDot,
  longTaskGroupOf,
  longTaskIsLive,
  pathBase,
  recheckRouteOf,
  seenRouteOf,
  stopRouteOf,
  type LongTaskGroup,
} from '@dsh-workbench/shared';
import { IconChecklistOutlineRegular, Menu, StateDot, Tag } from '@deepseek-ai/dsh-client-ui-primitives';
import { postWrite } from '@/shared/hooks/use-host-write';
import { useExternalActions } from '@/shared/hooks/use-external-actions';
import { useShellLongTasks } from '@/shared/hooks/use-shell-long-tasks';
import { SchemaLongTaskView } from '@/shared/components/long-task/SchemaLongTaskView';
import type { SchemaLongTaskViewProps } from '@/shared/components/long-task/SchemaLongTaskView';
import styles from './LongTaskFooterAction.module.css';

export interface LongTaskFooterActionProps {
  readonly wide?: boolean | undefined;
  readonly t: Translate;
  readonly pickWorkspacePath?: ((path: string) => void) | undefined;
  readonly openDetail?: ((unit: string, id: string) => void) | undefined;
}

type DoneKind = 'stop' | 'recheck' | 'answer';

interface Busy {
  readonly kind: DoneKind;
  readonly id: string;
}

interface Failed extends Busy {
  readonly text: string;
}

const NETWORK: Readonly<Record<DoneKind, string>> = {
  stop: '网络不通，停止请求没发出去',
  recheck: '网络不通，重查请求没发出去',
  answer: '网络不通，回执没交出去',
};

const URL_PATTERN = /^https?:\/\//i;

const ACK_DWELL_MS = 1500;

const GROUP_TITLE = {
  needs: 'longTask.group.needs',
  running: 'longTask.group.running',
  problem: 'longTask.group.problem',
  settled: 'longTask.group.settled',
} as const;

function failedTextOf(failed: Failed | null, kind: DoneKind, id: string): string | null {
  return failed?.kind === kind && failed.id === id ? failed.text : null;
}

function resourceOf(kind: DoneKind, unit: string): string {
  if (kind === 'stop') return stopRouteOf(unit);
  if (kind === 'recheck') return recheckRouteOf(unit);
  return answerRouteOf(unit);
}

export function ackableLongTaskRows(rows: readonly ShellLongTaskRow[]): ShellLongTaskRow[] {
  return rows.filter((row) => !longTaskIsLive(row.status) && row.seen !== true);
}

export function LongTaskFooterAction({
  wide,
  t,
  pickWorkspacePath,
  openDetail,
}: LongTaskFooterActionProps) {
  const rows = useShellLongTasks();
  const openOf = (path: string): (() => void) | undefined => {
    if (pickWorkspacePath === undefined) return undefined;
    return () => {
      setOpen(false);
      pickWorkspacePath(path);
    };
  };
  const external = useExternalActions(() => undefined);
  const [filter, setFilter] = useState<LongTaskGroup | null>(null);
  const [busy, setBusy] = useState<Busy | null>(null);
  const [failed, setFailed] = useState<Failed | null>(null);
  const [open, setOpen] = useState(false);
  const dominant: LongTaskGroup | null = rows.some(
    (row) => row.status === 'needs-human',
  )
    ? 'needs'
    : rows.some((row) => row.status === 'failed')
      ? 'problem'
      : null;
  const badgeTone = dominant === 'problem' ? 'problem' : 'warning';
  const [acked] = useState<Set<string>>(() => new Set());
  const listId = useId();
  const [visible, setVisible] = useState<ReadonlySet<string>>(() => new Set());

  const ackOne = useCallback((row: ShellLongTaskRow): void => {
    if (acked.has(row.id)) return;
    acked.add(row.id);
    void postWrite(
      'actions',
      seenRouteOf(row.unit),
      { id: row.id },
      '网络不通，标记为已查看的请求没发出去',
    ).then((outcome) => {
      if (!outcome.ok) acked.delete(row.id);
    });
  }, [acked]);

  const openRowDetail = useCallback(
    (row: ShellLongTaskRow): void => {
      ackOne(row);
      openDetail?.(row.unit, row.id);
      setVisible(new Set());
      setOpen(false);
    },
    [ackOne, openDetail],
  );

  useEffect(() => {
    const list = document.getElementById(listId);
    if (!open || list === null) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        setVisible((current) => {
          let changed = false;
          const next = new Set(current);
          for (const entry of entries) {
            const id = entry.target.getAttribute('data-wb-seat');
            if (id === null) continue;
            if (entry.isIntersecting && !next.has(id)) {
              next.add(id);
              changed = true;
            } else if (!entry.isIntersecting && next.has(id)) {
              next.delete(id);
              changed = true;
            }
          }
          return changed ? next : current;
        });
      },
      { threshold: 0.5 },
    );
    for (const element of list.querySelectorAll('[data-wb-seat]')) observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [open, listId, rows, filter]);

  useEffect(() => {
    if (!open) return undefined;
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    for (const row of ackableLongTaskRows(rows)) {
      if (acked.has(row.id) || !visible.has(row.id)) continue;
      timers.set(
        row.id,
        setTimeout(() => {
          ackOne(row);
        }, ACK_DWELL_MS),
      );
    }
    return () => {
      for (const timer of timers.values()) clearTimeout(timer);
    };
  }, [open, rows, visible, ackOne, acked]);

  if (rows.length === 0) return null;

  const waiting = rows.some((row) => row.status === 'needs-human');
  const states = rows
    .filter((row) => longTaskIsLive(row.status) || row.seen !== true)
    .map((row) => longTaskDot(row.status));
  const dotState = waiting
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
  const workspaces = new Set(rows.map((row) => row.workspace));
  const contextOf = (row: ShellLongTaskRow): string =>
    workspaces.size > 1 ? `${pathBase(row.workspace) || row.workspace} · ${row.unit}` : row.unit;
  const presentGroups = LONG_TASK_GROUP_ORDER.filter((group) => grouped[group].length > 0);
  const showChips = presentGroups.length > 1;
  const activeFilter: LongTaskGroup | null =
    filter !== null && grouped[filter].length > 0 ? filter : null;
  const visibleGroups: readonly LongTaskGroup[] =
    activeFilter === null ? LONG_TASK_GROUP_ORDER : [activeFilter];

  const run = async (kind: DoneKind, row: ShellLongTaskRow, body: Record<string, unknown>): Promise<void> => {
    setBusy({ kind, id: row.id });
    setFailed(null);
    try {
      const outcome = await postWrite('actions', resourceOf(kind, row.unit), body, NETWORK[kind]);
      if (!outcome.ok) setFailed({ kind, id: row.id, text: outcome.message });
    } finally {
      setBusy((current) => (current?.kind === kind && current.id === row.id ? null : current));
    }
  };

  const busyIdOf = (kind: DoneKind, id: string): string | null =>
    busy?.kind === kind && busy.id === id ? id : null;
  const openSafe = (url: string): void => {
    if (URL_PATTERN.test(url)) external.open(url);
  };

  const entry = h(
    'button',
    {
      type: 'button',
      className: wide === true ? styles.entryWide : styles.entry,
      'aria-label': t('longTask.list.entry', { n: rows.length }),
      'aria-haspopup': 'menu',
      'aria-expanded': open,
      ...(wide === true ? {} : { title: t('longTask.list.title') }),
      onClick: () => {
        if (open) setVisible(new Set());
        setOpen((value) => !value);
      },
    },
    wide === true
      ? h('span', { className: styles.dot }, h(StateDot, { state: dotState }))
      : h(
          'span',
          { className: styles.icon, 'aria-hidden': true },
          h(IconChecklistOutlineRegular, { size: 16 }),
          dotState === 'idle'
            ? null
            : h(
                'span',
                { className: styles.badge },
                dotState === 'ongoing'
                  ? h('span', { className: styles.badgeBusy })
                  : h(StateDot, { state: dotState, size: 8 }),
              ),
        ),
    wide === true
      ? h('span', { className: styles.label }, t('longTask.list.title'))
      : null,
    wide === true && dominant !== null
      ? h(
          'span',
          {
            className: styles.countBadge,
            title: t('longTask.list.entry', { n: rows.length }),
          },
          h(Tag, { tone: badgeTone === 'problem' ? 'danger' : 'warning' }, t(GROUP_TITLE[dominant])),
        )
      : null,
  );

  const wiringOf = (
    row: ShellLongTaskRow,
  ): Pick<
    SchemaLongTaskViewProps,
    'stopping' | 'stopFailed' | 'rechecking' | 'recheckFailed' | 'answering' | 'answerFailed'
  > => ({
    stopping: busyIdOf('stop', row.id),
    stopFailed: failedTextOf(failed, 'stop', row.id),
    rechecking: busyIdOf('recheck', row.id),
    recheckFailed: failedTextOf(failed, 'recheck', row.id),
    answering: busyIdOf('answer', row.id),
    answerFailed: failedTextOf(failed, 'answer', row.id),
  });

  const rowOf = (row: ShellLongTaskRow): JSX.Element =>
    h(
      'div',
      {
        key: row.id,
        className: styles.seat,
        'data-wb-seat': row.id,
      },
      h(SchemaLongTaskView, {
        rows: [row],
        context: contextOf(row),
        ...(openDetail === undefined ? {} : { onOpenDetail: openRowDetail }),
      ...(pickWorkspacePath === undefined
        ? {}
        : {
            contextActionLabel: t('longTask.list.openWorkspace', {
              name: pathBase(row.workspace) || row.workspace,
            }),
            onContextPress: openOf(row.workspace),
          }),
      ...wiringOf(row),
      t,
      onStop: (one: ShellLongTaskRow) => {
        void run('stop', one, { id: one.id });
      },
      onRecheck: (one: ShellLongTaskRow, stageId: string) => {
        void run('recheck', one, { id: one.id, stageId });
      },
      onAnswer: (
        one: ShellLongTaskRow,
        stageId: string,
        values: Readonly<Record<string, string>>,
      ) => {
        void run('answer', one, { id: one.id, stageId, values });
      },
      onOpenUrl: openSafe,
      onCopy: external.copy,
      copied: external.copied,
        dense: true,
      }),
    );

  return h(
    Menu,
    {
      open,
      onClose: () => {
        setVisible(new Set());
        setOpen(false);
      },
      portal: true,
      autoFocus: true,
      className: wide === true ? styles.anchorWide : styles.anchor,
      listClassName: styles.menu,
      anchor: entry,
    },
    h(
      'div',
      { className: styles.header },
      h('span', { className: styles.title }, t('longTask.list.title')),
      showChips
        ? h(
            'div',
            { className: styles.chips, role: 'group', 'aria-label': t('longTask.list.title') },
            ...([null, 'needs', 'running', 'problem'] as const).map((group) => {
        const count = group === null ? rows.length : grouped[group].length;
        if (group !== null && count === 0) return null;
        const active = activeFilter === group;
        return h(
          'button',
          {
            key: group ?? 'all',
            type: 'button',
            className: styles.chip,
            'data-active': active ? '' : undefined,
            'aria-pressed': active,
            onClick: () => {
              setVisible(new Set());
              setFilter(active ? null : group);
            },
          },
                group === null ? t('longTask.list.all') : t(GROUP_TITLE[group]),
                h('span', { className: styles.chipCount }, String(count)),
              );
            }),
          )
        : null,
    ),
    h(
      'div',
      { className: styles.list, id: listId },
      ...visibleGroups.map((group) => {
            const groupRows = grouped[group];
            if (groupRows.length === 0) return null;
            return h(
              'section',
              { key: group, className: styles.section, 'data-group': group },
              h(
                'div',
                { className: styles.sectionTitle },
                h('span', { className: styles.sectionName }, t(GROUP_TITLE[group])),
              ),
              ...groupRows.map((row) => rowOf(row)),
            );
        })),
  );
}
