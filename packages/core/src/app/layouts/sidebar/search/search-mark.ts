import type { SessionSearchItem } from '@dsh-workbench/shared';

export type SearchHighlightSpan = SessionSearchItem['highlights'][number];

export interface MarkSegment {
  readonly text: string;
  readonly marked: boolean;
}

const NON_WORD = /^[^\p{L}\p{N}\p{M}_]*$/u;
const SNIPPET_LEAD_CHARS = 16;
const PHRASE_GAP = 3;

const JSON_ESCAPES: Readonly<Record<string, string>> = {
  '"': '"',
  '\\': '\\',
  '/': '/',
};

interface TextRange {
  readonly start: number;
  readonly end: number;
}

export function queryRanges(text: string, query: string): readonly SearchHighlightSpan[] {
  const lower = text.toLowerCase();
  if (lower.length !== text.length) return [];
  const found: TextRange[] = [];
  for (const term of query.replaceAll('"', ' ').toLowerCase().split(/\s+/u)) {
    if (term === '') continue;
    for (let at = lower.indexOf(term); at !== -1; at = lower.indexOf(term, at + 1)) {
      found.push({ start: at, end: at + term.length });
    }
  }
  found.sort((left, right) => left.start - right.start || right.end - left.end);
  const merged: TextRange[] = [];
  for (const range of found) {
    const last = merged.at(-1);
    if (last !== undefined && range.start <= last.end) {
      merged[merged.length - 1] = { start: last.start, end: Math.max(last.end, range.end) };
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}

export function splitMarked(
  text: string,
  ranges: readonly SearchHighlightSpan[],
): readonly MarkSegment[] {
  const parts: MarkSegment[] = [];
  let cursor = 0;
  for (const range of ranges) {
    if (range.end <= cursor || range.end > text.length) continue;
    const start = Math.max(range.start, cursor);
    if (start > cursor) parts.push({ text: text.slice(cursor, start), marked: false });
    parts.push({ text: text.slice(start, range.end), marked: true });
    cursor = range.end;
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor), marked: false });
  return parts;
}

function displayedUnit(source: string): string {
  if (source.startsWith('\\u')) return String.fromCharCode(Number.parseInt(source.slice(2), 16));
  const escaped = source.length === 2 && source.startsWith('\\') ? JSON_ESCAPES[source[1] as string] : undefined;
  return escaped ?? ' ';
}

interface ReadableText {
  readonly text: string;
  readonly from: readonly number[];
  readonly to: readonly number[];
}

function readable(text: string, field: SessionSearchItem['field'] | undefined): ReadableText {
  const units = field === 'tool-call' ? /(?:\s|\\[nrt])+|\\(?:u[0-9a-fA-F]{4}|["\\/])/gu : /\s+/gu;
  let shown = '';
  const from: number[] = [];
  const to: number[] = [];
  let cursor = 0;
  const copy = (until: number): void => {
    for (; cursor < until; cursor += 1) {
      from.push(shown.length);
      to.push(shown.length);
      shown += text[cursor] as string;
    }
  };
  for (const unit of text.matchAll(units)) {
    copy(unit.index);
    const source = unit[0];
    const start = shown.length;
    shown += displayedUnit(source);
    from.push(start);
    to.push(start);
    for (let index = 1; index < source.length; index += 1) {
      from.push(start);
      to.push(shown.length);
    }
    cursor = unit.index + source.length;
  }
  copy(text.length);
  from.push(shown.length);
  to.push(shown.length);
  return { text: shown, from, to };
}

function leadingMatch(text: string, ranges: readonly TextRange[]): number {
  let best = { start: ranges[0]?.start ?? 0, length: 0 };
  let run = best;
  let previousEnd = -Infinity;
  for (const { start, end } of ranges) {
    const joins = start - previousEnd <= PHRASE_GAP && NON_WORD.test(text.slice(previousEnd, start));
    run = joins ? { start: run.start, length: run.length + end - start } : { start, length: end - start };
    if (run.length > best.length) best = run;
    previousEnd = end;
  }
  return best.start;
}

export function snippetSegments(
  snippet: string,
  highlights: readonly SearchHighlightSpan[],
  field: SessionSearchItem['field'] | undefined,
): readonly MarkSegment[] {
  const shown = readable(snippet, field);
  const ranges: TextRange[] = highlights.flatMap(({ start, end }) =>
    end <= start || end > snippet.length
      ? []
      : [{ start: shown.from[start] as number, end: shown.to[end] as number }],
  );
  const first = leadingMatch(shown.text, ranges);
  let cursor = first > SNIPPET_LEAD_CHARS ? first - SNIPPET_LEAD_CHARS : 0;
  const unit = shown.text.charCodeAt(cursor);
  if (cursor > 0 && unit >= 0xdc00 && unit <= 0xdfff) cursor -= 1;
  const parts: MarkSegment[] = cursor === 0 ? [] : [{ text: '…', marked: false }];
  for (const { start, end } of ranges) {
    if (start < cursor || end <= start) continue;
    if (start > cursor) parts.push({ text: shown.text.slice(cursor, start), marked: false });
    parts.push({ text: shown.text.slice(start, end), marked: true });
    cursor = end;
  }
  if (cursor < shown.text.length) parts.push({ text: shown.text.slice(cursor), marked: false });
  return parts;
}


export function markedSegments(text: string, query: string): readonly MarkSegment[] {
  return splitMarked(text, queryRanges(text, query));
}
