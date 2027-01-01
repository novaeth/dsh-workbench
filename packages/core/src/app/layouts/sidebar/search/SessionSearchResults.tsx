import { Fragment, createElement as h, useEffect, useRef } from 'react';
import type { RenderSlot, SessionStatusSnapshot, SessionsSnapshot, Translate } from '@dsh-workbench/shared';
import { sessionNode, type LongTaskPresence } from '@/modules/sessions';
import { SessionSearchResult } from './SessionSearchResult';
import { SessionSearchSkeleton } from './SessionSearchSkeleton';
import type { SessionSearchView } from './use-session-search';
import styles from './SessionSearchResult.module.css';

export interface SessionSearchResultsProps {
  readonly search: SessionSearchView;
  readonly scrollRef: { readonly current: HTMLDivElement | null };
  readonly statusById: SessionStatusSnapshot;
  readonly list: SessionsSnapshot;
  readonly pinned: ReadonlySet<string>;
  readonly archivedSet: ReadonlySet<string>;
  readonly longTasks: LongTaskPresence;
  readonly currentId: string | undefined;
  readonly onOpen: (sessionId: string) => void;
  readonly renderSlot: RenderSlot;
  readonly t: Translate;
}

export function SessionSearchResults({
  search,
  scrollRef,
  statusById,
  list,
  pinned,
  archivedSet,
  longTasks,
  currentId,
  onOpen,
  renderSlot,
  t,
}: SessionSearchResultsProps): JSX.Element {
  const moreRef = useRef<HTMLButtonElement>(null);
  const more = search.more;
  const showMore = search.showMore;
  const hits = search.hits.hits;

  useEffect(() => {
    if (!more) return undefined;
    const element = scrollRef.current;
    if (element === null) return undefined;
    const reachBottom = (): void => {
      if (element.ownerDocument.activeElement === moreRef.current) return;
      if (element.scrollTop > 0 && Math.ceil(element.scrollTop + element.clientHeight) >= element.scrollHeight) {
        showMore();
      }
    };
    element.addEventListener('scroll', reachBottom, { passive: true });
    return () => element.removeEventListener('scroll', reachBottom);
  }, [more, showMore, scrollRef]);

  return (
    <>
      {hits.map((hit) => (
        <SessionSearchResult
          key={hit.row.id}
          hit={hit}
          node={sessionNode(
            hit.row,
            statusById,
            list,
            pinned,
            archivedSet,
            longTasks.bySession,
            longTasks.waitingBySession,
          )}
          query={search.query}
          active={hit.row.id === currentId}
          onOpen={onOpen}
          renderSlot={renderSlot}
          t={t}
        />
      ))}
      {search.skeleton ? (
        search.more ? (
          <button
            ref={moreRef}
            type="button"
            className={styles.more}
            aria-label={t('session.search.more')}
            onClick={search.showMore}
          >
            <SessionSearchSkeleton rows={1} />
          </button>
        ) : (
          <div role="status" aria-label={t('session.search.pending')}>
            <SessionSearchSkeleton rows={hits.length === 0 ? 2 : 1} />
          </div>
        )
      ) : null}
      {!search.skeleton && hits.length === 0 && search.status === 'unavailable' ? (
        <div className={styles.empty}>{t('session.search.unavailable')}</div>
      ) : null}
      {!search.skeleton && hits.length === 0 && (search.status === 'ready' || search.status === 'error') ? (
        <div className={styles.empty} role="status">{t('session.search.empty')}</div>
      ) : null}
    </>
  );
}
