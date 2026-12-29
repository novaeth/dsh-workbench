import { asRecord } from '../../../contract/guards.js';
import type {
  GitTransportKind,
  MarketSourceConfig,
  MarketSourcesPayload,
} from '../../../contract/protocol/market-index.js';
import { currentMarketSourceOf } from '../../../lib/market-index.js';
import { sourceCapabilitiesOf } from '../../../lib/market-source-capabilities.js';
import { parseSourceConfig } from './market-index-parse.js';

export { currentMarketSourceOf, marketSourceOf } from '../../../lib/market-index.js';

export interface MarketSourcesParse {
  readonly payload: MarketSourcesPayload;
  readonly problems: readonly string[];
}

function transportsOf(raw: unknown): Readonly<Record<string, GitTransportKind>> {
  const record = asRecord(raw);
  const found: Record<string, GitTransportKind> = {};
  if (record === undefined) return found;
  for (const [host, kind] of Object.entries(record)) {
    if (host === '' || (kind !== 'https' && kind !== 'ssh')) continue;
    found[host] = kind;
  }
  return found;
}

export function publishableSourcesOf(payload: MarketSourcesPayload): readonly MarketSourceConfig[] {
  return payload.sources.filter((source) => sourceCapabilitiesOf(source).publishable);
}

export function publishDestinationOf(
  payload: MarketSourcesPayload,
  askedId?: string,
): MarketSourceConfig | undefined {
  const asked = typeof askedId === 'string' ? askedId.trim() : '';
  if (asked !== '') {
    return payload.sources.find((source) => source.id === asked && source.kind === 'git');
  }
  const publishable = publishableSourcesOf(payload);
  if (publishable.length === 1) return publishable[0];
  if (publishable.length > 1) return publishable.find((source) => source.id === payload.selected);
  const current = currentMarketSourceOf(payload);
  return current?.kind === 'git' ? current : undefined;
}

export function parseMarketSources(raw: unknown): MarketSourcesParse {
  const record = asRecord(raw);
  const list = record !== undefined && Array.isArray(record['sources']) ? record['sources'] : [];
  const sources: MarketSourceConfig[] = [];
  const problems: string[] = [];
  for (const item of list) {
    const parsed = parseSourceConfig(item);
    if (!parsed.ok) {
      problems.push(parsed.problem.detail);
      continue;
    }
    sources.push(parsed.source);
  }
  const selectedRaw = record === undefined ? undefined : record['selected'];
  const selected =
    typeof selectedRaw === 'string' && sources.some((source) => source.id === selectedRaw)
      ? selectedRaw
      : null;
  return {
    payload: {
      sources,
      selected,
      transports: transportsOf(record === undefined ? undefined : record['transports']),
    },
    problems,
  };
}
