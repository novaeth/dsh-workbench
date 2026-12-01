import { createElement as h, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import dayjs from 'dayjs';
import type {
  PresentationArtifact,
  PresentationLink,
  LongTaskSnapshot,
  LongTaskStage,
  LongTaskStageEvent,
  Translate,
} from '@dsh-workbench/shared';
import { LONG_TASK_ARTIFACT_MAX, LONG_TASK_LINK_MAX, Link } from '@dsh-workbench/shared';
import { Button, writeClipboard } from '@deepseek-ai/dsh-client-ui-primitives';
import { longTaskUrlOf } from './long-task-links';
import styles from './LongTaskStageTree.module.css';

export interface LongTaskStageTreeProps {
  readonly snapshot: LongTaskSnapshot;
  readonly t: Translate;
  readonly onRecheck?: (stageId: string) => void;
  readonly onAnswer?: (stageId: string, values: Readonly<Record<string, string>>) => void;
  readonly answering?: boolean | undefined;
  readonly rechecking?: boolean | undefined;
}

const COLLAPSE_AT = 3;

function deepestWaitingOf(stages: readonly LongTaskStage[]): LongTaskStage | null {
  let best: LongTaskStage | null = null;
  let bestDepth = -1;
  const visit = (rows: readonly LongTaskStage[], depth: number): void => {
    for (const stage of rows) {
      if (stage.state === 'waiting' && depth >= bestDepth) {
        best = stage;
        bestDepth = depth;
      }
      visit(stage.children, depth + 1);
    }
  };
  visit(stages, 0);
  return best;
}

function collapsedOf(stage: LongTaskStage): boolean {
  return stage.state === 'done' && stage.children.length > COLLAPSE_AT;
}

function clockOf(value: string | undefined): string {
  return value === undefined ? '' : dayjs(value).format('HH:mm');
}

function timeTextOf(stage: LongTaskStage): string {
  const start = clockOf(stage.startedAt);
  const end = clockOf(stage.endedAt);
  if (start === '') return end;
  if (end === '' || end === start) return start;
  return `${start}–${end}`;
}

function linkChipsOf(links: readonly PresentationLink[]): ReactNode[] {
  const chips: ReactNode[] = [];
  const seen = new Set<string>();
  for (const link of links) {
    const href = longTaskUrlOf(link.href);
    if (href === null || seen.has(href)) continue;
    seen.add(href);
    chips.push(
      h(
        'span',
        { className: styles.linkChip, key: `${href}@${link.text}` },
        h(Link, { href }, h('span', { className: styles.linkText }, link.text)),
      ),
    );
    if (chips.length >= LONG_TASK_LINK_MAX) break;
  }
  return chips;
}

function eventRowsOf(events: readonly LongTaskStageEvent[]): ReactNode[] {
  return events.map((event, index) =>
    h(
      'li',
      {
        className: styles.event,
        'data-stage-event': '',
        'data-kind': event.kind,
        key: `${String(index)}:${event.at}:${event.text}`,
      },
      h('time', { className: styles.eventAt, dateTime: event.at }, clockOf(event.at) || event.at),
      h('span', { className: styles.eventText }, event.text),
      ...linkChipsOf(event.links ?? []),
    ),
  );
}

function artifactRowsOf(artifacts: readonly PresentationArtifact[], t: Translate): ReactNode[] {
  const rows: ReactNode[] = [];
  const seen = new Set<string>();
  for (const artifact of artifacts) {
    const text = artifact.text.trim();
    if (text === '') continue;
    const href = artifact.href === undefined ? null : longTaskUrlOf(artifact.href);
    const key = href ?? artifact.sha ?? text;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push(
      h(
        'li',
        { className: styles.artifact, key },
        h(
          'span',
          { className: styles.artifactBody },
          h('span', { className: styles.artifactText }, text),
          artifact.meta === undefined ? null : h('span', { className: styles.artifactMeta }, artifact.meta),
          artifact.sha === undefined ? null : h('span', { className: styles.artifactSha }, artifact.sha),
        ),
        href === null
          ? null
          : h(
              'span',
              { className: styles.artifactActions },
              h(Link, { className: styles.artifactLink, href }, t('longTask.artifact.open')),
            ),
      ),
    );
    if (rows.length >= LONG_TASK_ARTIFACT_MAX) break;
  }
  return rows;
}

export function LongTaskStageTree({ snapshot, t, onRecheck, onAnswer, answering, rechecking }: LongTaskStageTreeProps) {
  const [expanded, setExpanded] = useState<Readonly<Record<string, boolean | undefined>>>({});
  const [draft, setDraft] = useState<
    Readonly<Record<string, Readonly<Record<string, string>> | undefined>>
  >({});
  const [waitingNode, setWaitingNode] = useState<HTMLElement | null>(null);
  const waiting = deepestWaitingOf(snapshot.stages);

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
        : h('ol', { className: `${styles.events} ${styles.stageEvents}` }, eventRowsOf(stage.events)),
      stage.artifacts.length === 0
        ? null
        : h(
            'ul',
            { className: `${styles.artifacts} ${styles.stageArtifacts}` },
            artifactRowsOf(stage.artifacts, t),
          ),
      stage.links.length === 0
        ? null
        : h('div', { className: `${styles.links} ${styles.stageLinks}` }, linkChipsOf(stage.links)),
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
  ): ReactNode =>
    rows.length === 0
      ? null
      : h(
          'div',
          { className: styles.overviewBlock },
          h('h3', { className: styles.blockHeading }, title),
          kind === 'events'
            ? h('ol', { className: styles.events }, rows)
            : kind === 'artifacts'
              ? h('ul', { className: styles.artifacts }, rows)
              : h('div', { className: styles.links }, rows),
        );

  const root = snapshot.root;
  const rootEvents = eventRowsOf(root.events);
  const rootArtifacts = artifactRowsOf(root.artifacts, t);
  const rootLinks = linkChipsOf(root.links);
  const overview =
    rootEvents.length === 0 && rootArtifacts.length === 0 && rootLinks.length === 0
      ? null
      : h(
          'section',
          { className: styles.overview, 'aria-label': t('longTask.tree.overview') },
          h('h2', { className: styles.overviewHeading }, t('longTask.tree.overview')),
          overviewBlock(t('longTask.tree.events'), 'events', rootEvents),
          overviewBlock(t('longTask.detail.artifacts'), 'artifacts', rootArtifacts),
          overviewBlock(t('longTask.detail.links'), 'links', rootLinks),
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
    h('ol', { className: styles.stages }, snapshot.stages.map((stage) => stageOf(stage))),
    overview,
  );
}