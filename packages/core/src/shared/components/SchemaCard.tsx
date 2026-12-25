import { createElement as h, Fragment, useState } from 'react';
import type { BoardModuleProps, CardView, ShellLongTaskRow, Translate } from '@dsh-workbench/shared';
import { Card, CardHead, blockerOfError } from '@dsh-workbench/shared';
import { useApiResource } from '@/shared/hooks/data/use-api-resource';
import { useCapabilityGate } from '@/shared/hooks/runtime/use-capability-gate';
import { useLongTaskActions, type LongTaskActions } from '@/shared/hooks/data/use-long-task-actions';
import { useShellLongTasks } from '@/shared/hooks/data/use-shell-long-tasks';
import { SchemaLongTaskView } from './long-task/SchemaLongTaskView';
import { longTaskViewProps } from './long-task/long-task-view-props';
import { longTaskInWorkspace } from './long-task/long-task-scope';
import { useUnitBoard, type CardFeed } from '@/shared/hooks/unit/use-unit-board';
import { SchemaCardView } from './SchemaCardView';

export interface SchemaCardProps extends BoardModuleProps {
  readonly unit: string;
  readonly view: CardView;
}

function useCardFeed(
  view: CardView,
  query: Readonly<Record<string, string | number | boolean | undefined>>,
  enabled: boolean,
  refreshToken: number,
): CardFeed {
  const state = useApiResource<unknown>(view.read.route, query, refreshToken, {
    enabled,
    ...(view.read.fact === undefined ? {} : { fact: view.read.fact }),
  });
  return { state, refreshing: state.phase === 'loading', at: state.at ?? null };
}

function useLongTaskRows(unit: string, world: BoardModuleProps['world']): readonly ShellLongTaskRow[] {
  const rows = useShellLongTasks();
  const workspace = world.current.workspace?.path ?? null;
  return rows.filter(
    (row) => row.unit === unit && longTaskInWorkspace(row, workspace),
  );
}

function treeOf(
  rows: readonly ShellLongTaskRow[],
  t: Translate,
  actions: LongTaskActions,
): JSX.Element | undefined {
  if (rows.length === 0) return undefined;
  return h(SchemaLongTaskView, longTaskViewProps(rows, t, actions));
}

export function SchemaCard(props: SchemaCardProps) {
  return props.view.customBody === undefined
    ? h(SchemaReadCard, props)
    : h(SchemaFrameCard, props);
}

function SchemaFrameCard(props: SchemaCardProps) {
  const title = props.t(props.view.titleKey);
  const platform = props.view.platform;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const rows = useLongTaskRows(props.unit, props.world);
  const actions = useLongTaskActions(props.t);
  const longTask = treeOf(rows, props.t, actions);
  const head = h(CardHead, {
    t: props.t,
    title,
    refreshing: false,
    onRefresh: props.onRefresh,
    ...(platform === undefined
      ? {}
      : { platformHref: platform.href, platform: props.t(platform.labelKey) }),
    ...(props.view.settingsGearKey === undefined
      ? {}
      : {
          gear: props.t(props.view.settingsGearKey),
          gearOpen: settingsOpen,
          onToggleGear: () => setSettingsOpen((open) => !open),
        }),
  });
  return h(
    Card,
    { t: props.t, title, refreshing: false, onRefresh: props.onRefresh, head },
    h(
      Fragment,
      null,
      props.view.customBody?.(props, {
        settingsOpen,
        onSettingsOpenChange: setSettingsOpen,
      }) ?? null,
      longTask,
    ),
  );
}

function SchemaReadCard(props: SchemaCardProps) {
  const { unit, view } = props;
  const gate = useCapabilityGate(unit, props.refreshToken);
  const readEnabled = view.read.enabled?.(props) ?? true;
  const query =
    typeof view.read.query === 'function' ? view.read.query(props) : (view.read.query ?? {});
  const feed = useCardFeed(view, query, gate.gated && readEnabled, props.refreshToken);
  const board = useUnitBoard({
    unit,
    gate,
    refreshToken: props.refreshToken,
    onRefresh: props.onRefresh,
    onSummary: props.onSummary,
    t: props.t,
    platformBlocker: (error, translate) =>
      blockerOfError(error, translate, {
        ask: { screen: translate('askAgent.screen.board'), step: unit },
      }),
    read: () => feed,
  });
  const rows = useLongTaskRows(unit, props.world);
  const actions = useLongTaskActions(props.t);
  return h(SchemaCardView, {
    ...props,
    state: board.feed.state,
    refreshing: board.feed.refreshing,
    ...(board.blocker === undefined ? {} : { blocker: board.blocker }),
    longTasks: rows,
    longTaskActions: actions,
  });
}
