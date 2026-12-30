import {
  createElement as h,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { LongTaskSnapshot, LongTaskStage, Translate } from '@dsh-workbench/shared';
import { LongTaskNeedBlock } from '@dsh-workbench/shared';
import { writeClipboard } from '@deepseek-ai/dsh-client-ui-primitives';
import { stageInterventionOf } from './long-task-intervention';
import {
  activeStageOf,
  artifactRowsOf,
  collapsedOf,
  eventRowsOf,
  excludeOfStage,
  linkRowsOf,
  moreChipOf,
  moreRowOf,
  timeTextOf,
} from './long-task-stage-tree-view';
import styles from './LongTaskStageTree.module.css';
const GAP_ROWS = 2;
function stageSectionOf(
  kind: 'artifacts' | 'links',
  rows: readonly ReactNode[],
  rest: number,
  t: Translate,
  onMore: () => void,
): ReactNode {
  if (rows.length === 0 && rest === 0) return null;
  const artifacts = kind === 'artifacts';
  const body = artifacts
    ? h('ul', { className: styles.artifacts }, rows, moreRowOf(t, rest, onMore))
    : h('div', { className: styles.links }, rows, moreChipOf(t, rest, onMore));
  return h(
    'div',
    {
      className: artifacts
        ? `${styles.stageSection} ${styles.stageArtifacts}`
        : `${styles.stageSection} ${styles.stageLinks}`,
    },
    h(
      'span',
      { className: styles.sectionLabel },
      t(artifacts ? 'longTask.detail.artifacts' : 'longTask.detail.links'),
    ),
    body,
  );
}

export interface LongTaskStageTreeProps {
  readonly snapshot: LongTaskSnapshot;
  readonly t: Translate;
  readonly onRecheck?: (stageId: string) => void;
  readonly onOpenUrl?: (url: string) => void;
  readonly onAnswer?: (stageId: string, values: Readonly<Record<string, string>>) => void;
  readonly answering?: boolean | undefined;
  readonly rechecking?: boolean | undefined;
}

export function LongTaskStageTree({
  snapshot,
  t,
  onRecheck,
  onOpenUrl,
  onAnswer,
  answering,
  rechecking,
}: LongTaskStageTreeProps) {
  const root = useRef<HTMLElement | null>(null);
  const [expanded, setExpanded] = useState<Readonly<Record<string, boolean | undefined>>>({});
  const [openSections, setOpenSections] = useState<Readonly<Record<string, boolean | undefined>>>({});
  const [copied, setCopied] = useState<string | null>(null);
  const activeId = activeStageOf(snapshot.stages)?.id ?? '';
  const copyOf = (key: string, text: string): void => {
    void writeClipboard(text);
    setCopied(key);
    globalThis.setTimeout(() => {
      setCopied((current) => (current === key ? null : current));
    }, 1200);
  };

  const sectionOpen = (key: string): boolean => openSections[key] === true;
  const toggleSection = (key: string) => (): void => {
    setOpenSections((current) => ({ ...current, [key]: current[key] !== true }));
  };

  useEffect(() => {
    const box = root.current;
    if (box === null || activeId === '') return undefined;
    const frame = globalThis.requestAnimationFrame(() => {
      const node = box.querySelector<HTMLElement>(`[data-stage-id="${activeId}"]`);
      if (node === null) return;
      const head = box
        .closest('[data-long-task-detail]')
        ?.querySelector<HTMLElement>('[data-long-task-head]');
      const row = node.querySelector<HTMLElement>('[data-stage-head]');
      const gap = GAP_ROWS * (row?.getBoundingClientRect().height ?? 0);
      node.style.scrollMarginTop = `${String((head?.getBoundingClientRect().height ?? 0) + gap)}px`;
      node.scrollIntoView?.({ block: 'start' });
    });
    return () => {
      globalThis.cancelAnimationFrame(frame);
    };
  }, [snapshot.id, activeId]);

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

  const needOf = (stage: LongTaskStage): ReactNode => {
    const intervention = stageInterventionOf(stage, t, {
      copied,
      rechecking,
      answering,
      onOpenUrl,
      onCopy: copyOf,
      onRecheck,
      onAnswer,
    });
    if (intervention === undefined) return null;
    return h(LongTaskNeedBlock, {
      intervention,
      emptyHint: t('longTask.need.bare'),
      variant: 'card',
      slotId: stage.id,
    });
  };

  const stageOf = (stage: LongTaskStage): ReactNode => {
    const open = expandedOf(stage);
    const time = timeTextOf(stage);
    const needs = collapsedOf(stage);
    const why = stage.why === undefined ? '' : stage.why.trim();
    const events =
      why === '' ? stage.events : stage.events.filter((event) => event.text.trim() !== why);
    const stageEvents = eventRowsOf(events, t);
    const artifactsKey = `${stage.id}:artifacts`;
    const linksKey = `${stage.id}:links`;
    const stageArtifacts = artifactRowsOf(
      stage.artifacts,
      t,
      copied,
      copyOf,
      sectionOpen(artifactsKey) ? Infinity : undefined,
    );
    const stageLinks = linkRowsOf(
      stage.links,
      excludeOfStage(stage),
      sectionOpen(linksKey) ? Infinity : undefined,
    );
    const hasExtras =
      stageArtifacts.rows.length > 0 ||
      stageArtifacts.rest > 0 ||
      stageLinks.chips.length > 0 ||
      stageLinks.rest > 0;
    return h(
      'li',
      {
        className: styles.stage,
        key: stage.id,
        'data-stage-id': stage.id,
        'data-stage-state': stage.state,

      },
      h(
        'div',
        { className: styles.stageHead, 'data-stage-head': '' },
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
        time === ''
          ? null
          : h('time', { className: styles.stageTime, dateTime: stage.endedAt ?? stage.startedAt }, time),
      ),
      stage.state === 'failed' && stage.why !== undefined && stage.why.trim() !== ''
        ? h('p', { className: styles.why, 'data-stage-why': '' }, stage.why)
        : null,
      events.length === 0
        ? null
        : h('ol', { className: `${styles.events} ${styles.stageEvents}` }, stageEvents),
      hasExtras
        ? h(
            'div',
            { className: styles.stageExtras, 'data-stage-extras': '' },
            stageSectionOf('artifacts', stageArtifacts.rows, stageArtifacts.rest, t, toggleSection(artifactsKey)),
            stageSectionOf('links', stageLinks.chips, stageLinks.rest, t, toggleSection(linksKey)),
          )
        : null,
      needOf(stage),
      open && stage.children.length > 0
        ? h('ol', { className: styles.children }, stage.children.map((child) => stageOf(child)))
        : null,
    );
  };

  const headline =
    snapshot.headline === undefined || snapshot.headline.trim() === ''
      ? snapshot.target
      : snapshot.headline;

  return h(
    'article',
    // eslint-disable-next-line react-hooks/refs -- h 就是 createElement，ref 由 React 落到 article 上，这里不读 ref.current
    { className: styles.tree, ref: root, 'aria-label': headline, 'data-long-task-tree': '' },
    h('ol', { className: styles.stages }, snapshot.stages.map((stage) => stageOf(stage))),
  );
}
