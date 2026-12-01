import { createElement as h, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import type { LongTaskSnapshot, LongTaskStage, Translate } from '@dsh-workbench/shared';
import { Link } from '@dsh-workbench/shared';
import { Button, writeClipboard } from '@deepseek-ai/dsh-client-ui-primitives';
import { longTaskUrlOf } from './long-task-links';
import {
  artifactRowsOf,
  collapsedOf,
  deepestWaitingOf,
  eventRowsOf,
  excludeOfRoot,
  excludeOfStage,
  linkRowsOf,
  moreChipOf,
  moreRowOf,
  timeTextOf,
} from './long-task-stage-tree-view';
import styles from './LongTaskStageTree.module.css';
function stageSectionOf(
  kind: 'artifacts' | 'links',
  rows: readonly ReactNode[],
  rest: number,
  t: Translate,
): ReactNode {
  if (rows.length === 0 && rest === 0) return null;
  return kind === 'artifacts'
    ? h('ul', { className: `${styles.artifacts} ${styles.stageArtifacts}` }, rows, moreRowOf(t, rest))
    : h('div', { className: `${styles.links} ${styles.stageLinks}` }, rows, moreChipOf(t, rest));
}

export interface LongTaskStageTreeProps {
  readonly snapshot: LongTaskSnapshot;
  readonly t: Translate;
  readonly onRecheck?: (stageId: string) => void;
  readonly onAnswer?: (stageId: string, values: Readonly<Record<string, string>>) => void;
  readonly answering?: boolean | undefined;
  readonly rechecking?: boolean | undefined;
}

export function LongTaskStageTree({ snapshot, t, onRecheck, onAnswer, answering, rechecking }: LongTaskStageTreeProps) {
  const [expanded, setExpanded] = useState<Readonly<Record<string, boolean | undefined>>>({});
  const [draft, setDraft] = useState<
    Readonly<Record<string, Readonly<Record<string, string>> | undefined>>
  >({});
  const [waitingNode, setWaitingNode] = useState<HTMLElement | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const waiting = deepestWaitingOf(snapshot.stages);
  const copyOf = (key: string, text: string): void => {
    void writeClipboard(text);
    setCopied(key);
    globalThis.setTimeout(() => {
      setCopied((current) => (current === key ? null : current));
    }, 1200);
  };

  const goToWaiting = (): void => {
    waitingNode?.scrollIntoView?.({ block: 'nearest' });
  };

  const expandedOf = (stage: LongTaskStage): boolean => {
    const override = expanded[stage.id];
    return override === undefined ? !collapsedOf(stage) : override;
  };

  const toggleOf = (stage: LongTaskStage) => (): void => {
    setExpanded((current) => {
      const now = current[stage.id] === undefined ? !collapsedOf(stage) : current[stage.id] === true;
      return { ...current, [stage.id]: !now };
    });
  };

  const valuesOf = (stageId: string): Readonly<Record<string, string>> => draft[stageId] ?? {};

  const writeValuesOf = (stageId: string) => (values: Readonly<Record<string, string>>): void => {
    setDraft((current) => ({ ...current, [stageId]: values }));
  };

  const needOf = (stage: LongTaskStage): ReactNode => {
    const intervention = stage.intervention;
    if (stage.state !== 'waiting' || intervention === undefined) return null;
    const fields = intervention.fields ?? [];
    const values = valuesOf(stage.id);
    const answerable = stage.answerable === true && fields.length > 0;
    const missing = fields.some(
      (field) => field.required === true && (values[field.key] ?? '').trim() === '',
    );
    const change = writeValuesOf(stage.id);
    const submit = (event: FormEvent<HTMLFormElement>): void => {
      event.preventDefault();
      if (!answerable || missing || answering === true) return;
      const sent: Record<string, string> = {};
      for (const field of fields) sent[field.key] = values[field.key] ?? '';
      onAnswer?.(stage.id, sent);
    };
    const actions: ReactNode[] = [];
    for (const action of intervention.actions ?? []) {
      if (action.kind === 'open-url') {
        const url = longTaskUrlOf(action.url);
        if (url === null) continue;
        actions.push(
          h(
            'span',
            { className: styles.linkChip, key: `open-url:${action.url}` },
            h(Link, { href: url }, action.label ?? t('longTask.act.open')),
          ),
        );
        continue;
      }
      actions.push(
        h(
          Button,
          {
            type: 'button',
            size: 'sm',
            variant: 'outline',
            key: `copy:${action.text}`,
            onClick: () => {
              void writeClipboard(action.text);
            },
          },
          action.label ?? t('longTask.act.copy'),
        ),
      );
    }
    if (stage.resumable === true) {
      actions.push(
        h(
          'span',
          { key: 'recheck', 'data-stage-recheck': stage.id },
          h(
            Button,
            {
              type: 'button',
              size: 'sm',
              variant: 'outline',
              disabled: rechecking === true,
              onClick: () => onRecheck?.(stage.id),
            },
            t('longTask.handled'),
          ),
        ),
      );
    }
    const form = answerable
      ? h(
          'form',
          { className: styles.form, onSubmit: submit },
          h(
            'div',
            { className: styles.fields },
            fields.map((field) =>
              h(
                'label',
                { className: styles.field, key: field.key },
                h(
                  'span',
                  { className: styles.fieldLabel },
                  field.label,
                  field.required === true
                    ? h('span', { className: styles.required, 'aria-hidden': 'true' }, '*')
                    : null,
                ),
                h('input', {
                  className: styles.input,
                  type: field.kind === 'secret' ? 'password' : 'text',
                  autoComplete: field.kind === 'secret' ? 'new-password' : 'off',
                  spellCheck: false,
                  placeholder: field.placeholder,
                  'aria-required': field.required === true,
                  value: values[field.key] ?? '',
                  onChange: (event: ChangeEvent<HTMLInputElement>) => {
                    change({ ...values, [field.key]: event.currentTarget.value });
                  },
                }),
              ),
            ),
          ),
          h(
            'div',
            { className: styles.formFoot, 'data-stage-submit': stage.id },
            h(
              Button,
              {
                type: 'submit',
                size: 'sm',
                variant: 'primary',
                disabled: missing || answering === true,
              },
              intervention.submitLabel ?? t('longTask.submit'),
            ),
          ),
        )
      : null;
    return h(
      'section',
      { className: styles.needCard, 'data-stage-need': stage.id, 'aria-label': intervention.title },
      h('p', { className: styles.needTitle }, intervention.title),
      intervention.hint === undefined || intervention.hint === ''
        ? null
        : h('p', { className: styles.needHint }, intervention.hint),
      actions.length === 0 ? null : h('div', { className: styles.actions }, actions),
      form,
    );
  };

  const stageOf = (stage: LongTaskStage): ReactNode => {
    const open = expandedOf(stage);
    const time = timeTextOf(stage);
    const needs = collapsedOf(stage);
    const stageEvents = eventRowsOf(stage.events, t);
    const stageArtifacts = artifactRowsOf(stage.artifacts, t, copied, copyOf);
    const stageLinks = linkRowsOf(stage.links, excludeOfStage(stage));
    return h(
      'li',
      {
        className: styles.stage,
        key: stage.id,
        'data-stage-id': stage.id,
        'data-stage-state': stage.state,
        ref: waiting !== null && stage.id === waiting.id ? setWaitingNode : undefined,
      },
      h(
        'div',
        { className: styles.stageHead },
        h('span', { className: styles.dot, 'data-stage-dot': '', 'aria-hidden': 'true' }),
        h('span', { className: styles.stageTitle }, stage.title),
        stage.attempt > 1
          ? h('span', { className: styles.stageAttempt }, t('longTask.attempt', { attempt: stage.attempt }))
          : null,
        stage.children.length === 0
          ? null
          : h(
              'span',
              { className: styles.stageCount },
              t('longTask.progress.text', { done: stage.progress.done, total: stage.progress.total }),
            ),
        time === ''
          ? null
          : h('time', { className: styles.stageTime, dateTime: stage.endedAt ?? stage.startedAt }, time),
        stage.state === 'stopped'
          ? h('span', { className: styles.stageMark, 'data-stage-stopped': '' }, t('longTask.tree.stopped'))
          : null,
        stage.state === 'skipped'
          ? h('span', { className: styles.stageMark, 'data-stage-skipped': '' }, t('longTask.tree.skipped'))
          : null,
        needs
          ? h(
              'button',
              {
                type: 'button',
                className: styles.toggle,
                'data-stage-toggle': stage.id,
                'aria-expanded': open,
                onClick: toggleOf(stage),
              },
              open
                ? t('longTask.tree.collapse')
                : t('longTask.tree.expand', { count: stage.children.length }),
            )
          : null,
      ),
      stage.state === 'failed' && stage.why !== undefined && stage.why.trim() !== ''
        ? h('p', { className: styles.why, 'data-stage-why': '' }, stage.why)
        : null,
      stage.events.length === 0
        ? null
        : h('ol', { className: `${styles.events} ${styles.stageEvents}` }, stageEvents),
      stageSectionOf('artifacts', stageArtifacts.rows, stageArtifacts.rest, t),
      stageSectionOf('links', stageLinks.chips, stageLinks.rest, t),
      needOf(stage),
      open && stage.children.length > 0
        ? h('ol', { className: styles.children }, stage.children.map((child) => stageOf(child)))
        : null,
    );
  };

  const overviewBlock = (
    title: string,
    kind: 'events' | 'artifacts' | 'links',
    rows: readonly ReactNode[],
    rest: number,
  ): ReactNode =>
    rows.length === 0 && rest === 0
      ? null
      : h(
          'div',
          { className: styles.overviewBlock },
          h('h3', { className: styles.blockHeading }, title),
          kind === 'events'
            ? h('ol', { className: styles.events }, rows)
            : kind === 'artifacts'
              ? h('ul', { className: styles.artifacts }, rows, moreRowOf(t, rest))
              : h('div', { className: styles.links }, rows, moreChipOf(t, rest)),
        );

  const root = snapshot.root;
  const rootEvents = eventRowsOf(root.events, t);
  const rootArtifacts = artifactRowsOf(root.artifacts, t, copied, copyOf);
  const rootLinks = linkRowsOf(root.links, excludeOfRoot(root));
  const overview =
    rootEvents.length === 0 &&
    rootArtifacts.rows.length === 0 &&
    rootArtifacts.rest === 0 &&
    rootLinks.chips.length === 0 &&
    rootLinks.rest === 0
      ? null
      : h(
          'section',
          { className: styles.overview, 'aria-label': t('longTask.tree.overview') },
          h('h2', { className: styles.overviewHeading }, t('longTask.tree.overview')),
          overviewBlock(t('longTask.tree.events'), 'events', rootEvents, 0),
          overviewBlock(t('longTask.detail.artifacts'), 'artifacts', rootArtifacts.rows, rootArtifacts.rest),
          overviewBlock(t('longTask.detail.links'), 'links', rootLinks.chips, rootLinks.rest),
        );

  const headline =
    snapshot.headline === undefined || snapshot.headline.trim() === ''
      ? snapshot.target
      : snapshot.headline;

  return h(
    'article',
    { className: styles.tree, 'aria-label': headline },
    waiting === null
      ? null
      : h(
          'p',
          { className: styles.needsBar, 'data-stage-goto': waiting.id },
          h('span', { className: styles.needsLabel }, t('longTask.detail.intervention')),
          h('span', { className: styles.needsSep, 'aria-hidden': 'true' }, '·'),
          h('span', { className: styles.needsTitle }, waiting.title),
          h(
            Button,
            {
              type: 'button',
              size: 'sm',
              variant: 'outline',
              onClick: goToWaiting,
            },
            t('longTask.act.open'),
          ),
        ),
    overview,
    h('ol', { className: styles.stages }, snapshot.stages.map((stage) => stageOf(stage))),
  );
}
