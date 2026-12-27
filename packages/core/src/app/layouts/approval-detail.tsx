import { Fragment, createElement as h, useEffect, useMemo, useState } from 'react';
import type {
  ApprovalDetailProps,
  ApprovalInput,
  EnvironmentView,
  ReactNode,
  SnapshotSelectorHook,
  Translate,
  UnitManifest,
  UnitToolRuntime,
} from '@dsh-workbench/shared';
import { ApprovalDetail, ApprovalPlan } from '@dsh-workbench/shared';
import { MarkdownText } from '@deepseek-ai/dsh-client-ui-primitives';
import { PlanCard } from './approval-plan';
import type { PublishChangelog } from '@dsh-workbench/shared/contract/protocol/market-index';
import styles from './approval-detail.module.css';
import {
  approvalScreenOf,
  approvalViewOf,
  pluginToolIndexOf,
  type ApprovalScreenDeps,
  type ApprovalScreenId,
  type ApprovalScreenLoaded,
  type ApprovalScreenSpec,
} from './approval-screens';
import { textOf } from './approval-rows';

export type { ApprovalRow } from './approval-rows';
export {
  debugApprovalRows,
  moduleOperationRows,
  moduleSupplyRows,
  panelApprovalRows,
  planApprovalRows,
  pluginApprovalRows,
  recordApprovalRows,
  stopApprovalRows,
} from './approval-rows';
export {
  marketSourceRows,
  pluginToolIndexOf,
  publishRows,
  shellClaimsApprovalDetail,
  versionLineOf,
} from './approval-screens';

export interface ApprovalPlanView {
  readonly rows: readonly import('./approval-screens').ApprovalRow[];
  readonly warn?: string | undefined;
}

function runScreenLoad(
  screen: ApprovalScreenSpec,
  input: ApprovalInput,
  deps: ApprovalScreenDeps,
  fallback: ApprovalScreenLoaded,
  setLoaded: (value: ApprovalScreenLoaded) => void,
): () => void {
  let live = true;
  const pending = screen.load?.(input, deps);
  if (pending !== undefined) {
    void pending.then(
      (value) => {
        if (live) setLoaded(value);
      },
      () => {
        if (live) setLoaded(fallback);
      },
    );
  }
  return () => {
    live = false;
  };
}

function PublishChangelogSeat({
  changelog,
  t,
}: {
  readonly changelog: PublishChangelog | undefined;
  readonly t: Translate;
}) {
  if (changelog === undefined) return null;
  if (changelog.missing === true || changelog.text === undefined || changelog.text.trim() === '') {
    return h(
      'p',
      { className: styles.changelogMissing, role: 'note' },
      t('approval.publish.changelogMissing', { version: changelog.version }),
    );
  }
  return h(
    'section',
    { className: styles.changelog },
    h(
      'p',
      { className: styles.changelogTitle },
      changelog.pending === true
        ? t('approval.publish.changelogPending', { version: changelog.version })
        : t('approval.publish.changelog', { version: changelog.version }),
    ),
    h(
      'div',
      { className: styles.changelogBody },
      h(MarkdownText, {
        text: changelog.text,
        variant: 'compact',
        labels: {
          code: { copyLabel: t('markdown.copy'), copiedLabel: t('markdown.copied') },
          footnotes: t('markdown.footnotes'),
        },
      }),
    ),
  );
}

function PublishApprovalSeat({
  screen,
  input,
  t,
  workspace,
  session,
}: {
  readonly screen: ApprovalScreenSpec;
  readonly input: ApprovalInput;
  readonly t: Translate;
  readonly workspace: string | undefined;
  readonly session: string | undefined;
}) {
  const tool = input.tool;
  const unit = textOf(input.args, 'unit');
  const version = textOf(input.args, 'version');
  const author = textOf(input.args, 'author');
  const note = typeof input.args['changelogNote'] === 'string' ? input.args['changelogNote'] : '';
  const changelogType = textOf(input.args, 'changelogType');
  const target = textOf(input.args, 'target');
  const source = textOf(input.args, 'source');
  const loadInput = useMemo<ApprovalInput>(
    () => ({
      tool,
      args: {
        unit,
        version,
        author,
        changelogNote: note,
        changelogType,
        target,
        source,
      },
    }),
    [tool, unit, version, author, note, changelogType, target, source],
  );
  const [loaded, setLoaded] = useState<ApprovalScreenLoaded>({});
  useEffect(
    () => runScreenLoad(screen, loadInput, { workspace, session }, { preview: null }, setLoaded),
    [screen, loadInput, workspace, session],
  );
  const view = approvalViewOf(input, t, { workspace, session }, loaded);
  return h(
    ApprovalPlan,
    { rows: view?.rows ?? [] },
    h(PublishChangelogSeat, { changelog: loaded.preview?.changelog, t }),
  );
}

function MarketSourceApprovalSeat({
  screen,
  input,
  t,
}: {
  readonly screen: ApprovalScreenSpec;
  readonly input: ApprovalInput;
  readonly t: Translate;
}) {
  const tool = input.tool;
  const loadInput = useMemo<ApprovalInput>(() => ({ tool, args: {} }), [tool]);
  const [loaded, setLoaded] = useState<ApprovalScreenLoaded>({});
  useEffect(
    () => runScreenLoad(screen, loadInput, {}, { marketSources: null }, setLoaded),
    [screen, loadInput],
  );
  const view = approvalViewOf(input, t, {}, loaded);
  return h(ApprovalPlan, { rows: view?.rows ?? [] });
}

export function shellApprovalRenderer(
  manifests: () => readonly UnitManifest[],
  workspaceOf?: (() => string | null) | undefined,
  sessionOf?: (() => string | null) | undefined,
): (input: ApprovalInput, t: Translate) => ReactNode {
  return (input, t) => {
    const list = manifests();
    return shellApprovalDetail(
      input,
      t,
      pluginToolIndexOf(list),
      list,
      workspaceOf?.() ?? undefined,
      sessionOf?.() ?? undefined,
    );
  };
}

export interface WorkbenchApprovalDetailProps extends ApprovalDetailProps {
  readonly useEnvironments: SnapshotSelectorHook<readonly EnvironmentView[]>;
}

export function WorkbenchApprovalDetail(props: WorkbenchApprovalDetailProps) {
  props.useEnvironments((snapshot) => snapshot);
  return h(ApprovalDetail, props);
}

export function shellApprovalPlan(
  input: ApprovalInput,
  t: Translate,
  pluginTools?: ReadonlyMap<string, UnitToolRuntime> | undefined,
  manifests?: readonly UnitManifest[] | undefined,
): ApprovalPlanView | undefined {
  const view = approvalViewOf(input, t, { pluginTools, manifests });
  if (view === undefined) return undefined;
  return { rows: view.rows, ...(view.warn === undefined ? {} : { warn: view.warn }) };
}

export function shellApprovalDetail(
  input: ApprovalInput,
  t: Translate,
  pluginTools?: ReadonlyMap<string, UnitToolRuntime> | undefined,
  manifests?: readonly UnitManifest[] | undefined,
  workspace?: string | undefined,
  session?: string | undefined,
): ReactNode {
  const deps = { pluginTools, manifests, workspace, session };
  const screen = approvalScreenOf(input, deps);
  if (screen === undefined) return undefined;
  if (screen.id === 'publish') {
    return h(PublishApprovalSeat, { screen, input, t, workspace, session });
  }
  if (screen.id === 'market') {
    return h(MarketSourceApprovalSeat, { screen, input, t });
  }
  if (screen.id === 'plan') {
    const view = approvalViewOf(input, t, deps);
    return <ApprovalPlan rows={view?.rows ?? []}>{h(PlanCard, { args: input.args, t })}</ApprovalPlan>;
  }
  const view = approvalViewOf(input, t, deps);
  if (view === undefined) return undefined;
  if (view.rows.length === 0 && view.warn === undefined) return h(Fragment, null);
  return <ApprovalPlan rows={view.rows} {...(view.warn === undefined ? {} : { warn: view.warn })} />;
}

export type { ApprovalScreenId };
