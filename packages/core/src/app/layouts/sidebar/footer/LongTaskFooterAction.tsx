import { createElement as h, useCallback, useEffect, useId, useState } from 'react';
import type { ShellLongTaskRow, Translate } from '@dsh-workbench/shared';
import { pathBase, type LongTaskGroup } from '@dsh-workbench/shared';
import { IconChecklistOutlineRegular, Menu, StateDot, Tag } from '@deepseek-ai/dsh-client-ui-primitives';
import {
  longTaskActionProps,
  longTaskRowPropsOf,
  useLongTaskActions,
} from '@/shared/hooks/data/use-long-task-actions';
import { useShellLongTasks } from '@/shared/hooks/data/use-shell-long-tasks';
import { openLongTaskDetailOf, openLongTaskWorkspace } from '@/shared/hooks/data/long-task-navigation';
import { SchemaLongTaskView } from '@/shared/components/long-task/SchemaLongTaskView';
import { longTaskExternalUrlOf } from '@/shared/components/long-task/long-task-links';
import { browserTimers } from '@/kernel/client/store-kit';
import { footerModelOf, seenDwellOf } from './long-task-footer';
import styles from './LongTaskFooterAction.module.css';

export interface LongTaskFooterActionProps {
  readonly wide?: boolean | undefined;
  readonly t: Translate;
}

const GROUP_TITLE = {
  needs: 'longTask.group.needs',
  running: 'longTask.group.running',
  problem: 'longTask.group.problem',
  settled: 'longTask.group.settled',
} as const;

export function LongTaskFooterAction({ wide, t }: LongTaskFooterActionProps) {
  const rows = useShellLongTasks();
  const openOf = (path: string, session?: string): (() => void) => () => {
    setOpen(false);
    openLongTaskWorkspace(path, session);
  };
  const actions = useLongTaskActions(t);
  const { seen } = actions;
  const actionProps = longTaskActionProps(actions);
  const [filter, setFilter] = useState<LongTaskGroup | null>(null);
  const [open, setOpen] = useState(false);
  const listId = useId();
  const [dwell] = useState(() =>
    seenDwellOf({
      clock: browserTimers,
      onSeen: () => {},
    }),
  );
  useEffect(() => {
    dwell.setOnSeen(seen);
  }, [dwell, seen]);
  useEffect(() => () => dwell.dispose(), [dwell]);
  useEffect(() => {
    dwell.update(rows);
  }, [dwell, rows]);
  useEffect(() => {
    dwell.setActive(open);
  }, [dwell, open]);

  const openRowDetail = useCallback(
    (row: ShellLongTaskRow): void => {
      seen(row);
      openLongTaskDetailOf(row.unit, row.id);
      dwell.clearVisible();
      setOpen(false);
    },
    [seen, dwell],
  );

  useEffect(() => {
    const list = document.getElementById(listId);
    if (!open || list === null) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = entry.target.getAttribute('data-wb-seat');
          if (id !== null) dwell.noteVisible(id, entry.isIntersecting);
        }
      },
      { threshold: 0.5 },
    );
    for (const element of list.querySelectorAll('[data-wb-seat]')) observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [open, listId, rows, filter, dwell]);

  if (rows.length === 0) return null;

  const { dominant, badgeTone, dotState, grouped, showChips, activeFilter, visibleGroups } =
    footerModelOf(rows, filter);
  const contextOf = (row: ShellLongTaskRow): string =>
    `${pathBase(row.workspace) || row.workspace} · ${row.unit}`;

  const safeOpen = (url: string): void => {
    const safe = longTaskExternalUrlOf(url);
    if (safe !== null) actions.open(safe);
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
        if (open) dwell.clearVisible();
        setOpen((value) => !value);
      },
    },
    wide === true
      ? dotState === 'idle'
        ? null
        : h('span', { className: styles.dot }, h(StateDot, { state: dotState }))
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
        onOpenDetail: openRowDetail,
        contextActionLabel: t('longTask.list.openWorkspace', {
          name: pathBase(row.workspace) || row.workspace,
        }),
        onContextPress: openOf(row.workspace, row.session),
        ...actionProps,
        ...longTaskRowPropsOf(actions, row.id),
        onOpenUrl: safeOpen,
        t,
        dense: true,
      }),
    );

  return h(
    Menu,
    {
      open,
      onClose: () => {
        dwell.clearVisible();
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
              dwell.clearVisible();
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
