import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

import type {
  GitTransportKind,
  MarketSourceConfig,
  MarketSourcesAction,
  MarketSourcesPayload,
} from '@dsh-workbench/shared/contract/protocol/market-index';
import { writeJsonFileAsync } from '@dsh-workbench/shared/host-internal/runtime';
import { currentMarketSourceOf, parseMarketSources } from '@dsh-workbench/shared/host-internal/supply';
import { marketSourcesFileOf } from './market-source-cache';
import { readMarketSourcesConfig } from './market-sources-config';
import { hostLogOf } from '@dsh-workbench/shared/host-internal/text';

export type MarketSourcesWrite = Exclude<
  MarketSourcesAction,
  { readonly action: 'init' } | { readonly action: 'read-only' }
>;

export interface MarketSourcesStore {
  read(): MarketSourcesPayload;
  apply(action: MarketSourcesWrite): Promise<MarketSourcesPayload>;
  rememberTransport(host: string, kind: GitTransportKind): Promise<void>;
}

export interface MarketSourcesStoreOptions {
  readonly root: string;
  readonly logger?: { warn?(message: string): void } | undefined;
}

export function selectedMarketSource(payload: MarketSourcesPayload): MarketSourceConfig | undefined {
  return currentMarketSourceOf(payload);
}

function readPayload(path: string, logger?: { warn?(message: string): void }): MarketSourcesPayload {
  const snapshot = readMarketSourcesConfig({ file: path });
  for (const problem of snapshot.problems) {
    hostLogOf(logger).warn(`丢掉一个不合格的索引源：${problem}`);
  }
  return snapshot.payload;
}

async function writePayload(path: string, payload: MarketSourcesPayload): Promise<void> {
  mkdirSync(dirname(path), { recursive: true });
  await writeJsonFileAsync(path, payload);
}

function upsert(sources: readonly MarketSourceConfig[], source: MarketSourceConfig): MarketSourceConfig[] {
  const found = sources.findIndex((item) => item.id === source.id);
  if (found === -1) return [...sources, source];
  const next = [...sources];
  next[found] = source;
  return next;
}

export function createMarketSourcesStore(options: MarketSourcesStoreOptions): MarketSourcesStore {
  const path = marketSourcesFileOf(options.root);

  function read(): MarketSourcesPayload {
    return readPayload(path, options.logger);
  }

  async function rememberTransport(host: string, kind: GitTransportKind): Promise<void> {
    if (host === '') return;
    const current = read();
    const transports = { ...(current.transports ?? {}), [host]: kind };
    await writePayload(path, { ...current, transports });
  }

  async function apply(action: MarketSourcesWrite): Promise<MarketSourcesPayload> {
    const current = read();
    if (action.action === 'save') {
      const parsed = parseMarketSources({ sources: [action.source] });
      const source = parsed.payload.sources[0];
      if (source === undefined) throw new Error(parsed.problems[0] ?? '索引源不合格');
      const sources = upsert(current.sources, source);
      const selected = action.select === true ? source.id : current.selected;
      const payload: MarketSourcesPayload = { sources, selected: selected ?? source.id };
      await writePayload(path, payload);
      return payload;
    }
    if (action.action === 'remove') {
      const sources = current.sources.filter((source) => source.id !== action.id);
      const selected = current.selected === action.id ? null : current.selected;
      const payload: MarketSourcesPayload = { sources, selected };
      await writePayload(path, payload);
      return payload;
    }
    const selected =
      action.id === null ? null : current.sources.some((source) => source.id === action.id) ? action.id : current.selected;
    const payload: MarketSourcesPayload = { sources: current.sources, selected };
    await writePayload(path, payload);
    return payload;
  }

  return { read, apply, rememberTransport };
}
