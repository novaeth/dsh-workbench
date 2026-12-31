import { Fragment, createElement as h } from 'react';
import type { RenderSlot, Translate } from '@dsh-workbench/shared';
import { cx } from '@dsh-workbench/shared';
import { searchTermsOf, sessionStatuses, type SessionNode, type SessionSearchHit } from '@/modules/sessions';
import { markedSegments, snippetSegments, type MarkSegment } from './search-mark';
import { SessionLeading, SessionRowChrome } from '../session/SessionRowChrome';
import styles from './SessionSearchResult.module.css';

function Marked({ segments }: { readonly segments: readonly MarkSegment[] }): JSX.Element {
  return (
    <>
      {segments.map((segment, index) =>
        segment.marked ? (
          <mark key={index} className={styles.mark}>
            {segment.text}
          </mark>
        ) : (
          <Fragment key={index}>{segment.text}</Fragment>
        ),
      )}
    </>
  );
}

export interface SessionSearchResultProps {
  readonly hit: SessionSearchHit;
  readonly node: SessionNode;
  readonly query: string;
  readonly active: boolean;
  readonly onOpen: (sessionId: string) => void;
  readonly renderSlot: RenderSlot;
  readonly t: Translate;
}

export function SessionSearchResult({
  hit,
  node,
  query,
  active,
  onOpen,
  renderSlot,
  t,
}: SessionSearchResultProps): JSX.Element {
  const statuses = sessionStatuses(node, t);
  const titleSegments = markedSegments(hit.title, searchTermsOf(query));
  const excerpt =
    hit.field === 'title' || hit.snippet === undefined || hit.snippet === ''
      ? undefined
      : snippetSegments(hit.snippet, hit.highlights ?? [], hit.field);

  return (
    <SessionRowChrome
      node={node}
      statuses={statuses}
      renderSlot={renderSlot}
      t={t}
      className={cx(styles.row, active && styles.selected)}
      active={active}
      onOpen={() => onOpen(hit.row.id)}
      copyText={hit.title === '' ? undefined : hit.title}
    >
      <span className={styles.heading}>
        <SessionLeading node={node} statuses={statuses} renderSlot={renderSlot} />
        <span className={styles.title}>
          <Marked segments={titleSegments} />
        </span>
      </span>
      {excerpt !== undefined && excerpt.length > 0 ? (
        <span className={styles.meta}>
          <Marked segments={excerpt} />
        </span>
      ) : null}
    </SessionRowChrome>
  );
}
