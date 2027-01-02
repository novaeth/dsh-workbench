import { Fragment, createElement as h } from 'react';
import type { ApprovalInput, ReactNode, Translate } from '@dsh-workbench/shared';
import { ApprovalPlan } from '@dsh-workbench/shared';
import { MarkdownText } from '@deepseek-ai/dsh-client-ui-primitives';
import type { PublishChangelog } from '@dsh-workbench/shared/contract/protocol/market-index';
import { PlanCard } from './approval-plan';
import styles from './approval-detail.module.css';
import { approvalScreenOf, approvalViewOf, type ApprovalScreenDeps, type ApprovalScreenId, type ApprovalScreenSpec } from './approval-screens';
import { useApprovalScreenLoad } from './approval-load';

export type ApprovalSeatId = 'publish' | 'market' | 'plan' | 'rows';

export const APPROVAL_SEATS: Readonly<Record<ApprovalScreenId, ApprovalSeatId>> = {
  publish: 'publish',
  market: 'market',
  plan: 'plan',
  plugin: 'rows',
  supply: 'rows',
  record: 'rows',
  stop: 'rows',
  panel: 'rows',
  module: 'rows',
  debug: 'rows',
  shell: 'rows',
  undeclared: 'rows',
};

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

function PublishSeat({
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
  const scoped = { workspace, session };
  const loaded = useApprovalScreenLoad(screen.load?.(input, scoped));
  const view = approvalViewOf(input, t, scoped, loaded);
  return h(
    ApprovalPlan,
    { rows: view?.rows ?? [] },
    h(PublishChangelogSeat, { changelog: loaded.preview?.changelog, t }),
  );
}

function MarketSeat({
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

function renderPlanSeat(input: ApprovalInput, t: Translate, deps: ApprovalScreenDeps): ReactNode {
  const view = approvalViewOf(input, t, deps);
  return <ApprovalPlan rows={view?.rows ?? []}>{h(PlanCard, { args: input.args, t })}</ApprovalPlan>;
}

function renderRowsSeat(input: ApprovalInput, t: Translate, deps: ApprovalScreenDeps): ReactNode {
  const view = approvalViewOf(input, t, deps);
  if (view === undefined) return undefined;
  if (view.rows.length === 0 && view.warn === undefined) return h(Fragment, null);
  return <ApprovalPlan rows={view.rows} {...(view.warn === undefined ? {} : { warn: view.warn })} />;
}

type ApprovalSeatRenderer = (
  screen: ApprovalScreenSpec,
  input: ApprovalInput,
  t: Translate,
  deps: ApprovalScreenDeps,
) => ReactNode;

const SEAT_RENDERERS: Readonly<Record<ApprovalSeatId, ApprovalSeatRenderer>> = {
  publish: (screen, input, t, deps) =>
    h(PublishSeat, { screen, input, t, workspace: deps.workspace, session: deps.session }),
  market: (screen, input, t) => h(MarketSeat, { screen, input, t }),
  plan: (_screen, input, t, deps) => renderPlanSeat(input, t, deps),
  rows: (_screen, input, t, deps) => renderRowsSeat(input, t, deps),
};

export function approvalSeatOf(
  screen: ApprovalScreenSpec,
  input: ApprovalInput,
  t: Translate,
  deps: ApprovalScreenDeps,
): ReactNode {
  return SEAT_RENDERERS[APPROVAL_SEATS[screen.id]](screen, input, t, deps);
}

export function approvalSeatForOf(input: ApprovalInput, t: Translate, deps: ApprovalScreenDeps): ReactNode {
  const screen = approvalScreenOf(input, deps);
  if (screen === undefined) return undefined;
  return approvalSeatOf(screen, input, t, deps);
}
