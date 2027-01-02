import type { MarketSourceConfig } from '../contract/protocol/market-index.js';
import { gitAddressOf } from './git-address.js';

export const GIT_URL_PROBLEM = 'git 地址不合格（只收 http / https / ssh / scp 形式，且不能带凭据）';

export type SourceFromUrl =
  | { readonly ok: true; readonly source: MarketSourceConfig }
  | { readonly ok: false };

const HTTP_SCHEME = /^https?:\/\//i;
const GIT_SCHEME = /^(?:ssh|git\+ssh):\/\//i;
const SCP = /^([^@\s/:]+)@([^@\s:]+):(\S+)$/;
const REPO_FILE = /\.git(?:\/.*)?$/;
const GIT_PROTOCOLS = new Set(['http:', 'https:', 'ssh:', 'git+ssh:']);
const DEFAULT_PORTS: Readonly<Record<'https' | 'ssh', string>> = { https: '443', ssh: '22' };

function withoutTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

function hasQueryOrFragment(url: string): boolean {
  return url.includes('?') || url.includes('#');
}

export type SourceTransport = 'ssh' | 'git' | 'https' | 'http' | '';

export function sourceLabelTailOf(text: string): string {
  const tail = withoutTrailingSlash(text).split(/[/:]/).filter((part) => part !== '').pop() ?? '';
  return tail.replace(/\.git$/, '');
}

export function sourceTransportOf(url: string): SourceTransport {
  if (GIT_SCHEME.test(url) || SCP.test(url)) return 'ssh';
  if (/^git:\/\//i.test(url)) return 'git';
  if (/^https:\/\//i.test(url)) return 'https';
  if (/^http:\/\//i.test(url)) return 'http';
  return '';
}

export function urlCarriesCredential(url: string): boolean {
  const text = url.trim();
  if (text === '') return false;
  if (text.includes('://')) {
    let parsed: URL;
    try {
      parsed = new URL(text);
    } catch {
      return false;
    }
    if (parsed.password !== '') return true;
    return parsed.username !== '' && (parsed.protocol === 'http:' || parsed.protocol === 'https:');
  }
  const at = text.indexOf('@');
  if (at === -1) return false;
  return text.slice(0, at).includes(':');
}

export function httpUrlProblem(url: string): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return '不是合法 URL';
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '只收 http / https';
  if (parsed.username !== '' || parsed.password !== '') return 'URL 不能带凭据';
  if (parsed.search !== '' || parsed.hash !== '') return 'URL 不能带 query / fragment';
  return undefined;
}

export function gitUrlOk(url: string): boolean {
  const text = url.trim();
  if (text === '' || hasQueryOrFragment(text) || urlCarriesCredential(text)) return false;
  if (text.includes('://')) {
    let parsed: URL;
    try {
      parsed = new URL(text);
    } catch {
      return false;
    }
    return GIT_PROTOCOLS.has(parsed.protocol);
  }
  return SCP.test(text);
}

export function sourceFromUrl(raw: string): SourceFromUrl {
  const text = raw.trim();
  if (text === '' || hasQueryOrFragment(text) || urlCarriesCredential(text)) return { ok: false };
  const url = withoutTrailingSlash(text);
  if (HTTP_SCHEME.test(text)) {
    let parsed: URL;
    try {
      parsed = new URL(text);
    } catch {
      return { ok: false };
    }
    const asGit = REPO_FILE.test(parsed.pathname);
    const label = asGit ? sourceLabelTailOf(parsed.pathname) || parsed.hostname : parsed.hostname;
    if (label === '') return { ok: false };
    return { ok: true, source: { id: '', label, kind: asGit ? 'git' : 'http', url } };
  }
  if (GIT_SCHEME.test(text)) {
    let parsed: URL;
    try {
      parsed = new URL(text);
    } catch {
      return { ok: false };
    }
    if (parsed.hostname === '') return { ok: false };
    const label = sourceLabelTailOf(parsed.pathname) || parsed.hostname;
    return { ok: true, source: { id: '', label, kind: 'git', url } };
  }
  if (SCP.test(text)) {
    const label = sourceLabelTailOf(url);
    if (label === '') return { ok: false };
    return { ok: true, source: { id: '', label, kind: 'git', url } };
  }
  return { ok: false };
}

function isGitForm(url: string): boolean {
  if (HTTP_SCHEME.test(url)) return REPO_FILE.test(url);
  return GIT_SCHEME.test(url) || SCP.test(url);
}

function repoKeyOf(url: string): string | undefined {
  const address = gitAddressOf(url);
  if (address === undefined) return undefined;
  const port =
    address.port === undefined || String(address.port) === DEFAULT_PORTS[address.kind]
      ? ''
      : `:${String(address.port)}`;
  const path = address.path.replace(/\.git$/i, '');
  return `git:${address.host.toLowerCase()}${port}/${path}`;
}

function urlKeyOf(url: string): string {
  const bare = withoutTrailingSlash(url);
  try {
    return `url:${withoutTrailingSlash(new URL(bare).href)}`;
  } catch {
    return `url:${bare}`;
  }
}

function sourceKeyOf(url: string): string {
  const text = url.replace(/^git\+/, '');
  if (isGitForm(text)) {
    const repo = repoKeyOf(text);
    if (repo !== undefined) return repo;
  }
  return urlKeyOf(text);
}

export function sameSourceUrl(left: string, right: string): boolean {
  return sourceKeyOf(left.trim()) === sourceKeyOf(right.trim());
}
