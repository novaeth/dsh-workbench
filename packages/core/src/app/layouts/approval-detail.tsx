import { Fragment, createElement as h, useEffect, useRef, useState } from 'react';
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
  type ApprovalScreenId,
  type ApprovalScreenSpec,
} from './approval-screens';
import type { ApprovalLoad, ApprovalScreenLoaded } from './approval-load';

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

interface ApprovalLoadState {
  readonly key: string | undefined;
  readonly loaded: ApprovalScreenLoaded;
}

function useApprovalScreenLoad(load: ApprovalLoad | undefined): ApprovalScreenLoaded {
  const key = load?.key;
  const [state, setState] = useState<ApprovalLoadState>({ key: undefined, loaded: {} });
  if (state.key !== key) setState({ key, loaded: {} });
  const latest = useRef(load);
  useEffect(() => {
    latest.current = load;
  });
  useEffect(() => {
    const active = latest.current;
    if (active === undefined) return undefined;
    return active.start((loaded) => {
      if (latest.current?.key !== active.key) return;
      setState({ key: active.key, loaded });
    });
  }, [key]);
  return state.key === key ? state.loaded : {};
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
  const deps = { workspace, session };
  const loaded = useApprovalScreenLoad(screen.load?.(input, deps));
  const view = approvalViewOf(input, t, deps, loaded);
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
  const loaded = useApprovalScreenLoad(screen.load?.(input, {}));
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
