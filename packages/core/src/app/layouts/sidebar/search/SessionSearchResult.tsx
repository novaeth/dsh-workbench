import { Fragment, createElement as h } from 'react';
import type { RenderSlot, SessionId, Translate } from '@dsh-workbench/shared';
import { cx } from '@dsh-workbench/shared';
import { HoverCard, StateDot } from '@deepseek-ai/dsh-client-ui-primitives';
import { searchTermsOf, sessionStatuses, type SessionNode, type SessionSearchHit } from '@/modules/sessions';
import { markedSegments, snippetSegments, type MarkSegment } from './search-mark';
import { SessionHoverContent } from '../session/SessionRow';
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
  const primary = statuses[0];
  const titleSegments = markedSegments(hit.title, searchTermsOf(query));
  const excerpt =
    hit.field === 'title' || hit.snippet === undefined || hit.snippet === ''
      ? undefined
      : snippetSegments(hit.snippet, hit.highlights ?? [], hit.field);

  const open = (): void => onOpen(hit.row.id);

  return (
    <HoverCard
      anchor={
        <div
          className={cx(styles.row, active && styles.selected)}
          role="treeitem"
          aria-selected={active}
          tabIndex={0}
          onClick={open}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget) return;
            if (event.key !== 'Enter' && event.key !== ' ') return;
            if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            event.preventDefault();
            open();
          }}
        >
          <span className={styles.heading}>
            <span className={styles.leading}>
              {primary !== undefined && primary.state !== 'idle' ? (
                <StateDot state={primary.state} />
              ) : (
                renderSlot('sidebar.session.row.leading', { sessionId: hit.row.id as SessionId })
              )}
              {statuses.map((status) => (
                <span className="wb-visuallyHidden" key={status.label}>
                  {status.label}
                </span>
              ))}
            </span>
            <span className={styles.title}>
              <Marked segments={titleSegments} />
            </span>
          </span>
          {excerpt !== undefined && excerpt.length > 0 ? (
            <span className={styles.meta}>
              <Marked segments={excerpt} />
            </span>
          ) : null}
        </div>
      }
      content={
        <SessionHoverContent node={node} statuses={statuses} renderSlot={renderSlot} t={t} />
      }
      openDelayMs={800}
      copyText={hit.title === '' ? undefined : hit.title}
      copyLabel={t('session.copy')}
      copiedLabel={t('hover.copied')}
    />
  );
}
