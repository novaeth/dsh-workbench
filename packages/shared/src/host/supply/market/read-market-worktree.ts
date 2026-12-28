import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type {
  MarketIndex,
  MarketIndexEntry,
  MarketIndexProblem,
} from '../../../contract/protocol/market-index.js';
import { MARKET_INDEX_DIR, MARKET_INDEX_PATH } from '../../../contract/protocol/market-index.js';
import { assembleMarketIndex, collectMarketEntryFiles } from './market-index.js';
import { parseMarketIndexJson } from './market-index-parse.js';

export function marketIndexDirOf(sourcePath: string | undefined): string {
  const asked = (sourcePath ?? '').trim();
  const trimmed = asked.replace(/^\/+|\/+$/g, '');
  return trimmed === '' ? MARKET_INDEX_DIR : trimmed;
}

export function readPublishedMarket(input: {
  readonly worktree: string;
  readonly sourcePath: string | undefined;
}): {
  readonly indexPath: string;
  readonly index: MarketIndex | undefined;
  readonly problems: readonly MarketIndexProblem[];
} {
  const indexPath = marketIndexDirOf(input.sourcePath);
  const dir = join(input.worktree, indexPath);
  if (existsSync(dir)) {
    const assembled = assembleMarketIndex(collectMarketEntryFiles(dir));
    return assembled.ok
      ? { indexPath, index: assembled.index, problems: [] }
      : { indexPath, index: undefined, problems: assembled.problems };
  }
  const legacy = join(input.worktree, MARKET_INDEX_PATH);
  if (!existsSync(legacy)) return { indexPath, index: undefined, problems: [] };
  const parsed = parseMarketIndexJson(readFileSync(legacy, 'utf8'));
  return parsed.ok
    ? { indexPath, index: parsed.index, problems: [] }
    : { indexPath, index: undefined, problems: parsed.problems };
}

export function publishedEntryOf(
  index: MarketIndex | undefined,
  name: string,
): MarketIndexEntry | undefined {
  return index?.plugins.find((one) => one.name === name);
}
