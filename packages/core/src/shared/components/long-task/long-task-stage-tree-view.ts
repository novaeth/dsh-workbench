import { createElement as h, type ReactNode } from 'react';
import dayjs from 'dayjs';
import type {
  LongTaskStage,
  LongTaskStageEvent,
  LongTaskStageState,
  PresentationArtifact,
  PresentationLink,
  Translate,
} from '@dsh-workbench/shared';
import { LONG_TASK_ARTIFACT_MAX, LONG_TASK_LINK_MAX, Link } from '@dsh-workbench/shared';
import { Button } from '@deepseek-ai/dsh-client-ui-primitives';
import { longTaskUrlOf } from './long-task-links';
import styles from './LongTaskStageTree.module.css';
const COLLAPSE_AT = 3;

function deepestOf(
  stages: readonly LongTaskStage[],
  pick: (state: LongTaskStageState) => boolean,
): LongTaskStage | null {
  const pending: { readonly stage: LongTaskStage; readonly depth: number }[] = stages.map((stage) => ({
    stage,
    depth: 0,
  }));
  let best: LongTaskStage | null = null;
  let bestDepth = -1;
  while (pending.length > 0) {
    const item = pending.pop();
    if (item === undefined) break;
    if (pick(item.stage.state) && item.depth >= bestDepth) {
      best = item.stage;
      bestDepth = item.depth;
    }
    for (const child of item.stage.children) pending.push({ stage: child, depth: item.depth + 1 });
  }
  return best;
}

export function activeStageOf(stages: readonly LongTaskStage[]): LongTaskStage | null {
  return (
    deepestOf(stages, (state) => state === 'running') ??
    deepestOf(stages, (state) => state === 'waiting')
  );
}

export function collapsedOf(stage: LongTaskStage): boolean {
  return stage.state === 'done' && stage.children.length > COLLAPSE_AT;
}

function localClockOf(value: string | undefined): string {
  return value === undefined ? '' : dayjs(value).format('HH:mm:ss');
}

export function timeTextOf(stage: LongTaskStage): string {
  return localClockOf(stage.endedAt) || localClockOf(stage.startedAt);
}

export interface LinkRows {
  readonly chips: ReactNode[];
  readonly rest: number;
}

export function linkRowsOf(
  links: readonly PresentationLink[],
  exclude?: ReadonlySet<string>,
  limit?: number,
): LinkRows {
  const seen = new Set<string>();
  const kept: { readonly href: string; readonly text: string }[] = [];
  for (const link of links) {
    const href = longTaskUrlOf(link.href);
    if (href === null || seen.has(href) || exclude?.has(href) === true) continue;
    seen.add(href);
    kept.push({ href, text: link.text });
  }
  const shown = kept.slice(0, limit ?? LONG_TASK_LINK_MAX);
  const chips = shown.map((link) =>
    h(
      'span',
      { className: styles.linkChip, key: link.href },
      h(Link, { href: link.href }, h('span', { className: styles.linkText }, link.text)),
    ),
  );
  return { chips, rest: kept.length - shown.length };
}

function hrefsOf(links: readonly PresentationLink[]): string[] {
  const hrefs: string[] = [];
  for (const link of links) {
    const href = longTaskUrlOf(link.href);
    if (href !== null) hrefs.push(href);
  }
  return hrefs;
}

function excludeOf(
  events: readonly LongTaskStageEvent[],
  artifacts: readonly PresentationArtifact[],
): ReadonlySet<string> {
  const exclude = new Set<string>();
  for (const event of events) {
    for (const href of hrefsOf(event.links ?? [])) exclude.add(href);
  }
  for (const artifact of artifacts) {
    if (artifact.href === undefined) continue;
    const href = longTaskUrlOf(artifact.href);
    if (href !== null) exclude.add(href);
  }
  return exclude;
}

export function excludeOfStage(stage: LongTaskStage): ReadonlySet<string> {
  return excludeOf(stage.events, stage.artifacts);
}

function moreOf(
  t: Translate,
  rest: number,
  tag: 'span' | 'li',
  className: string,
  onMore?: () => void,
): ReactNode {
  if (rest <= 0) return null;
  const label = t('longTask.tree.more', { count: rest });
  return h(
    tag,
    { className, key: 'more' },
    onMore === undefined
      ? label
      : h(
          Button,
          {
            type: 'button',
            size: 'sm',
            variant: 'ghost',
            className: styles.moreButton,
            onClick: onMore,
          },
          label,
        ),
  );
}

export function moreChipOf(t: Translate, rest: number, onMore?: () => void): ReactNode {
  return moreOf(t, rest, 'span', styles.more, onMore);
}

export function moreRowOf(t: Translate, rest: number, onMore?: () => void): ReactNode {
  return moreOf(t, rest, 'li', styles.moreRow, onMore);
}

export function eventRowsOf(events: readonly LongTaskStageEvent[], t: Translate): ReactNode[] {
  return events.map((event, index) => {
    const links = linkRowsOf(event.links ?? []);
    return h(
      'li',
      {
        className: styles.event,
        'data-stage-event': '',
        'data-kind': event.kind,
        key: `${String(index)}:${event.at}:${event.text}`,
      },
      h('span', { className: styles.eventText }, event.text),
      ...links.chips,
      moreChipOf(t, links.rest),
      h('time', { className: styles.eventAt, dateTime: event.at }, localClockOf(event.at) || event.at),
    );
  });
}

export function artifactRowsOf(
  artifacts: readonly PresentationArtifact[],
  t: Translate,
  copied: string | null,
  copy: (key: string, text: string) => void,
  limit?: number,
): { rows: ReactNode[]; rest: number } {
  const seen = new Set<string>();
  const kept: {
    readonly artifact: PresentationArtifact;
    readonly text: string;
    readonly href: string | null;
    readonly key: string;
  }[] = [];
  for (const artifact of artifacts) {
    const text = artifact.text.trim();
    if (text === '') continue;
    const href = artifact.href === undefined ? null : longTaskUrlOf(artifact.href);
    const key = href ?? artifact.sha ?? text;
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push({ artifact, text, href, key });
  }
  const shown = kept.slice(0, limit ?? LONG_TASK_ARTIFACT_MAX);
  const rows = shown.map((item) =>
    h(
      'li',
      { className: styles.artifact, key: item.key },
      h(
        'span',
        { className: styles.artifactBody },
        h('span', { className: styles.artifactText }, item.text),
        item.artifact.meta === undefined ? null : h('span', { className: styles.artifactMeta }, item.artifact.meta),
        item.artifact.sha === undefined ? null : h('span', { className: styles.artifactSha }, item.artifact.sha),
      ),
      h(
        'span',
        { className: styles.artifactActions },
        item.href === null
          ? null
          : h(Link, { className: styles.artifactLink, href: item.href }, t('longTask.artifact.open')),
        h(
          Button,
          {
            type: 'button',
            size: 'sm',
            variant: 'ghost',
            onClick: () =>
              copy(
                item.key,
                [item.text, item.artifact.sha, item.href]
                  .filter((value) => value !== undefined && value !== null && value !== '')
                  .join('\n'),
              ),
          },
          copied === item.key ? t('longTask.artifact.copied') : t('longTask.artifact.copy'),
        ),
      ),
    ),
  );
  return { rows, rest: kept.length - shown.length };
}
