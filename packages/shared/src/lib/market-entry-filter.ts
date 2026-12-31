import type { MarketLocalizedText } from '../contract/protocol/market-index.js';
import { marketText } from './market-index.js';

export interface MarketEntryFilterFields {
  readonly name: string;
  readonly title?: MarketLocalizedText;
  readonly description?: MarketLocalizedText;
  readonly author?: string;
  readonly category?: string;
  readonly labels?: readonly string[];
  readonly keywords?: readonly string[];
}

export interface MarketEntryFilterState {
  readonly query: string;
  readonly category: string | null;
  readonly labels: readonly string[];
}

export function marketEntryHaystackOf(fields: MarketEntryFilterFields): string {
  return [
    fields.name,
    marketText(fields.title, 'zh'),
    marketText(fields.title, 'en'),
    marketText(fields.description, 'zh'),
    marketText(fields.description, 'en'),
    fields.author ?? '',
    ...(fields.labels ?? []),
    ...(fields.keywords ?? []),
  ]
    .join(' ')
    .toLowerCase();
}

export function marketEntryMatches(fields: MarketEntryFilterFields, state: MarketEntryFilterState): boolean {
  if (state.category !== null && fields.category !== state.category) return false;
  const labels = fields.labels ?? [];
  if (!state.labels.every((label) => labels.includes(label))) return false;
  const query = state.query.trim().toLowerCase();
  return query === '' || marketEntryHaystackOf(fields).includes(query);
}

export function filterMarketEntries<T>(
  entries: readonly T[],
  fieldsOf: (entry: T) => MarketEntryFilterFields,
  state: MarketEntryFilterState,
): readonly T[] {
  return entries.filter((entry) => marketEntryMatches(fieldsOf(entry), state));
}
