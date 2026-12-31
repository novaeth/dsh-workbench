import type { AuthLoss, RecipeAuth } from '../../contract/readers/data.js';
import { asRecord as recordOf, text as textOf } from '../../contract/guards.js';
import { authOf } from './page-probe-auth.js';
import { responseSpecOf, type ResponseSpec } from './page-probe-response.js';
import type { ManyPageRequest, PageProbeRequest, PageResponseSpec } from './page-probe-types.js';

export interface ResolvedPageRequest {
  readonly origin: string;
  readonly method: string;
  readonly url: string;
  readonly headers: Record<string, string>;
  readonly body: unknown;
  readonly contentType: 'json' | 'form';
  readonly response: ResponseSpec;
  readonly auth: RecipeAuth;
  readonly authLoss?: AuthLoss | undefined;
}

export interface PageRequestDefaults {
  readonly origin?: string | undefined;
  readonly method?: string | undefined;
  readonly contentType?: 'json' | 'form' | undefined;
  readonly auth?: RecipeAuth | undefined;
  readonly authLoss?: AuthLoss | undefined;
}

function queryRecordOf(value: unknown): Record<string, string | number | boolean> {
  const box = recordOf(value);
  const out: Record<string, string | number | boolean> = {};
  if (box === undefined) return out;
  for (const [name, entry] of Object.entries(box)) {
    if (typeof entry === 'string' || typeof entry === 'number' || typeof entry === 'boolean') out[name] = entry;
  }
  return out;
}

function headersRecordOf(value: unknown): Record<string, string> {
  const box = recordOf(value);
  const out: Record<string, string> = {};
  if (box === undefined) return out;
  for (const [name, entry] of Object.entries(box)) {
    if (typeof entry === 'string') out[name] = entry;
  }
  return out;
}

function baseUrlOf(raw: Record<string, unknown>, origin: string | undefined): string {
  if (typeof raw['url'] === 'string') return raw['url'];
  const path = typeof raw['path'] === 'string' ? raw['path'] : String(raw['path'] ?? '');
  return path.startsWith('/') ? `${origin ?? ''}${path}` : path;
}

export function resolvePageRequest(
  request: Partial<PageProbeRequest> | ManyPageRequest | ResolvedPageRequest,
  defaults: PageRequestDefaults = {},
): ResolvedPageRequest {
  const raw = request as unknown as Record<string, unknown>;
  const rawOrigin = textOf(raw['origin']);
  const originHint = rawOrigin === '' ? (defaults.origin ?? '') : rawOrigin;
  const url = new URL(baseUrlOf(raw, originHint === '' ? undefined : originHint));
  for (const [name, value] of Object.entries(queryRecordOf(raw['query']))) url.searchParams.set(name, String(value));
  const contentTypeText = textOf(raw['contentType']) !== '' ? textOf(raw['contentType']) : (defaults.contentType ?? 'json');
  const auth = authOf((raw['auth'] as RecipeAuth | undefined) ?? defaults.auth);
  const authLoss = raw['authLoss'] !== undefined ? (raw['authLoss'] as AuthLoss | undefined) : defaults.authLoss;
  const methodText = textOf(raw['method']);
  const body = raw['body'];
  return {
    origin: originHint === '' ? url.origin : originHint,
    method: methodText === '' ? (defaults.method ?? '') : methodText,
    url: url.toString(),
    headers: headersRecordOf(raw['headers']),
    body,
    contentType: contentTypeText === 'form' ? 'form' : 'json',
    response: responseSpecOf(raw['response'] as PageResponseSpec | undefined),
    auth,
    ...(authLoss === undefined ? {} : { authLoss }),
  };
}
