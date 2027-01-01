import type {
  SessionSearchArchived,
  SessionSearchFrame,
  SessionSearchItem,
  SessionSummary,
  SessionsSnapshot,
  WorkspaceView,
} from '@dsh-workbench/shared';
import { compareByRecency } from './session-recency';
import { workspaceSessionCandidates } from './workspace-sessions';

export interface SessionSearchRequest {
  readonly query: string;
  readonly archived?: SessionSearchArchived;
  readonly expanded?: boolean;
  readonly seen?: readonly string[];
  readonly continuation?: boolean;
}

export type SessionSearch = (
  request: SessionSearchRequest,
  signal: AbortSignal,
) => AsyncIterable<SessionSearchFrame>;

export interface SessionSearchHit {
  readonly row: SessionSummary;
  readonly title: string;
  readonly field?: SessionSearchItem['field'];
  readonly snippet?: string;
  readonly highlights?: SessionSearchItem['highlights'];
}

export interface SessionSearchHits {
  readonly hits: readonly SessionSearchHit[];
  readonly hasMore: boolean;
}

export interface SessionSearchInput {
  readonly workspaces: readonly WorkspaceView[];
  readonly list: SessionsSnapshot;
  readonly archivedIds: ReadonlySet<string>;
  readonly engaged?: ReadonlySet<string> | undefined;
  readonly query: string;
  readonly items?: readonly SessionSearchItem[] | undefined;
  readonly limit?: number | undefined;
  readonly hasMore?: boolean | undefined;
}

export const SESSION_SEARCH_RESULT_LIMIT = 20;

export const SEARCH_QUERY_MAX_CODE_UNITS = 500;

export function sanitizeSearchQuery(value: string): string {
  const withoutNul = value.replaceAll('\u0000', '');
  if (withoutNul.length <= SEARCH_QUERY_MAX_CODE_UNITS) return withoutNul;
  let end = SEARCH_QUERY_MAX_CODE_UNITS;
  const unit = withoutNul.charCodeAt(end - 1);
  if (unit >= 0xd800 && unit <= 0xdbff) end -= 1;
  return withoutNul.slice(0, end);
}

export function searchTermsOf(query: string): readonly string[] {
  return query
    .replaceAll('"', ' ')
    .toLowerCase()
    .split(/\s+/u)
    .filter((term) => term !== '');
}

function matchesMetadata(row: SessionSummary, terms: readonly string[]): boolean {
  const title = row.displayTitle.toLowerCase();
  const id = row.id.toLowerCase();
  return terms.every((term) => title.includes(term) || id.includes(term));
}

export function sessionSearchHits(input: SessionSearchInput): SessionSearchHits {
  const terms = searchTermsOf(input.query);
  if (terms.length === 0) return { hits: [], hasMore: false };

  const candidates = new Map(
    workspaceSessionCandidates({
      workspaces: input.workspaces,
      list: input.list,
      archivedIds: input.archivedIds,
      ...(input.engaged === undefined ? {} : { engaged: input.engaged }),
    }).map((candidate) => [candidate.row.id, candidate.row]),
  );

  const local = [...candidates.values()].filter((row) => matchesMetadata(row, terms)).sort(compareByRecency);

  const content = new Map<string, SessionSearchItem>();
  for (const item of input.items ?? []) {
    if (content.has(item.sessionId)) continue;
    if (!candidates.has(item.sessionId)) continue;
    content.set(item.sessionId, item);
  }

  const ordered = new Map<string, SessionSummary>();
  for (const row of local) ordered.set(row.id, row);
  for (const sessionId of content.keys()) {
    if (ordered.has(sessionId)) continue;
    const row = candidates.get(sessionId);
    if (row !== undefined) ordered.set(sessionId, row);
  }

  const limit = input.limit ?? SESSION_SEARCH_RESULT_LIMIT;
  const merged: SessionSearchHit[] = [];
  for (const [sessionId, row] of ordered) {
    const item = content.get(sessionId);
    const title = row.displayTitle !== '' ? row.displayTitle : (item?.title?.trim() ?? '');
    merged.push({
      row,
      title,
      ...(item === undefined ? {} : { field: item.field, snippet: item.snippet, highlights: item.highlights }),
    });
  }

  return {
    hits: merged.slice(0, limit),
    hasMore: input.hasMore === true || merged.length > limit,
  };
}
