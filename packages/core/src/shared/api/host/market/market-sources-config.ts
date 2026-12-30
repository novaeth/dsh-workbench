import { existsSync } from 'node:fs';

import type { MarketSourcesPayload } from '@dsh-workbench/shared/contract/protocol/market-index';
import { workbenchRoot } from '@dsh-workbench/shared/host-internal/data';
import { readJsonObject } from '@dsh-workbench/shared/host-internal/runtime';
import { parseMarketSources } from '@dsh-workbench/shared/host-internal/supply';
import { marketSourcesFileOf } from './market-source-cache';

export interface MarketSourcesConfigSnapshot {
  readonly payload: MarketSourcesPayload;
  readonly readable: boolean;
  readonly problems: readonly string[];
  readonly file: string;
}

export function readMarketSourcesConfig(
  input: { readonly root?: string | undefined; readonly file?: string | undefined } = {},
): MarketSourcesConfigSnapshot {
  const file = input.file ?? marketSourcesFileOf(input.root ?? workbenchRoot());
  const empty = parseMarketSources(undefined).payload;
  if (!existsSync(file)) return { payload: empty, readable: true, problems: [], file };
  const raw = readJsonObject(file);
  if (raw === undefined) return { payload: empty, readable: false, problems: [], file };
  const parsed = parseMarketSources(raw);
  return { payload: parsed.payload, readable: true, problems: parsed.problems, file };
}
