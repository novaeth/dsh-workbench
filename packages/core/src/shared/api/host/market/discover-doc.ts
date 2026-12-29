import type { DiscoverDoc, DiscoverDocKind } from '@dsh-workbench/shared/contract/protocol/market-index';

export const DISCOVER_DOC_FILES: Readonly<Record<DiscoverDocKind, string>> = {
  readme: 'README.md',
  changelog: 'CHANGELOG.md',
};

export const DISCOVER_DOC_MAX_BYTES = 200 * 1024;

export type DiscoverDocSourceResult =
  | { readonly state: 'text'; readonly text: string }
  | { readonly state: 'missing' }
  | { readonly state: 'unavailable'; readonly detail?: string | undefined };

export interface DiscoverDocSource {
  readonly key: string;
  read(): DiscoverDocSourceResult | Promise<DiscoverDocSourceResult>;
}

export interface DiscoverDocReader {
  read(kind: DiscoverDocKind, version: string, source: DiscoverDocSource): Promise<DiscoverDoc>;
}

export interface DiscoverDocReaderOptions {
  readonly maxBytes?: number | undefined;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function clipped(text: string, maxBytes: number): string {
  const buffer = Buffer.from(text, 'utf8');
  if (buffer.byteLength <= maxBytes) return text;
  return buffer.subarray(0, maxBytes).toString('utf8');
}

export function missingDocOf(kind: DiscoverDocKind, version: string): DiscoverDoc {
  return { ok: false, kind, version, reason: 'missing' };
}

export function unavailableDocOf(
  kind: DiscoverDocKind,
  version: string,
  detail?: string,
): DiscoverDoc {
  return {
    ok: false,
    kind,
    version,
    reason: 'unavailable',
    ...(detail === undefined || detail === '' ? {} : { detail }),
  };
}

export function createDiscoverDocReader(options: DiscoverDocReaderOptions = {}): DiscoverDocReader {
  const maxBytes = options.maxBytes ?? DISCOVER_DOC_MAX_BYTES;
  const cache = new Map<string, DiscoverDoc>();

  return {
    async read(kind, version, source) {
      const cacheKey = `${source.key}|${kind}`;
      const cached = cache.get(cacheKey);
      if (cached !== undefined) return cached;
      let result: DiscoverDocSourceResult;
      try {
        result = await source.read();
      } catch (error) {
        const detail = messageOf(error);
        return { ok: false, kind, version, reason: 'unavailable', detail };
      }
      if (result.state === 'unavailable') return unavailableDocOf(kind, version, result.detail);
      if (result.state === 'missing' || result.text.trim() === '') {
        const missing = missingDocOf(kind, version);
        cache.set(cacheKey, missing);
        return missing;
      }
      const doc: DiscoverDoc = { ok: true, kind, version, text: clipped(result.text, maxBytes) };
      cache.set(cacheKey, doc);
      return doc;
    },
  };
}
