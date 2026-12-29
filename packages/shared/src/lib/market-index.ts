import type {
  MarketIndexSource,
  MarketLocalizedText,
  MarketSourceConfig,
  MarketSourcesPayload,
} from '../contract/protocol/market-index.js';
import { gitInstallSourceOf, gitInstallSpecOf } from './git-install-spec.js';

export {
  gitInstallPackageOf as marketSpecPackage,
  gitInstallPathOf as marketSpecPath,
} from './git-install-spec.js';

const BRANCH = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;

export function currentMarketSourceOf(payload: MarketSourcesPayload): MarketSourceConfig | undefined {
  return payload.sources.find((source) => source.id === payload.selected);
}

export function marketSourceOf(
  payload: MarketSourcesPayload,
  askedId?: string | null,
): MarketSourceConfig | undefined {
  if (typeof askedId === 'string' && askedId !== '') {
    return payload.sources.find((source) => source.id === askedId);
  }
  return currentMarketSourceOf(payload);
}

export function marketBranchOk(value: string): boolean {
  const branch = value.trim();
  return (
    BRANCH.test(branch) &&
    !branch.includes('..') &&
    !branch.endsWith('/') &&
    !branch.endsWith('.') &&
    !branch.includes('@{')
  );
}

export function marketText(value: MarketLocalizedText | undefined, locale: string): string {
  if (value === undefined) return '';
  const zh = value.zh ?? '';
  const en = value.en ?? '';
  return locale.toLowerCase().startsWith('zh') ? zh || en : en || zh;
}

export function marketInstallTarget(
  name: string,
  version: string,
  source: MarketIndexSource,
): { readonly spec: string; readonly registry?: string } {
  if (source.type !== 'git') {
    const registry = (source.registry ?? '').trim();
    return { spec: `${name}@${version}`, ...(registry === '' ? {} : { registry }) };
  }
  const url = gitInstallSourceOf(source.url ?? '');
  const path = (source.path ?? '').trim().replace(/^\/+/, '');
  return { spec: gitInstallSpecOf(url, source.commit, path === '' ? undefined : path) };
}
