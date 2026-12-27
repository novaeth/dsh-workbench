import type { CallOverrides, RecipeAuth, RequestRecipe } from '../../contract/readers/data.js';
import { DEFAULT_RECIPE_MAX_BYTES, recipeAuthOf, recipeProblemOf } from './recipe-rules.js';

export interface RecipeWireResponse {
  readonly kind: 'json' | 'text';
  readonly path: string | undefined;
  readonly maxBytes: number;
}

export interface RecipeWire {
  readonly origin: string;
  readonly method: string;
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: unknown;
  readonly contentType: 'json' | 'form';
  readonly auth: RecipeAuth;
  readonly response: RecipeWireResponse;
  readonly authLoss?: RequestRecipe['authLoss'];
}

const MISSING_ORIGIN = '这条配方还没解析站点：缺少 origin（只写 site 的配方要先经宿主解析）';

export function recipeWireOf(recipe: RequestRecipe, overrides: CallOverrides = {}): RecipeWire {
  const problem = recipeProblemOf(recipe, overrides);
  if (problem !== undefined) throw new Error(problem);
  if (recipe.origin === undefined || recipe.origin === '') throw new Error(MISSING_ORIGIN);
  const path = overrides.path ?? recipe.request.path;
  const url = new URL(path.startsWith('/') ? `${recipe.origin}${path}` : path);
  const query: Record<string, string> = {};
  for (const [name, value] of Object.entries(recipe.request.query ?? {})) query[name] = String(value);
  for (const [name, value] of Object.entries(overrides.query ?? {})) query[name] = String(value);
  for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
  const headers = { ...(recipe.request.headers ?? {}), ...(overrides.headers ?? {}) };
  const body = overrides.body !== undefined ? overrides.body : recipe.request.body;
  const contentType = recipe.request.contentType ?? 'json';
  const base = recipe.response;
  const extra = overrides.response ?? {};
  return {
    origin: recipe.origin,
    method: recipe.request.method,
    url: url.toString(),
    headers,
    body,
    contentType,
    auth: recipeAuthOf(recipe),
    response: {
      kind: extra.kind ?? base?.kind ?? 'json',
      path: extra.path ?? base?.path,
      maxBytes: extra.maxBytes ?? base?.maxBytes ?? DEFAULT_RECIPE_MAX_BYTES,
    },
    ...(recipe.authLoss === undefined ? {} : { authLoss: recipe.authLoss }),
  };
}

export function recipeBodyTextOf(
  wire: Pick<RecipeWire, 'body' | 'contentType'>,
): string | undefined {
  if (wire.body === undefined) return undefined;
  if (wire.contentType === 'form') {
    const params = new URLSearchParams();
    for (const [name, entry] of Object.entries(wire.body as Readonly<Record<string, unknown>>)) {
      params.set(name, String(entry));
    }
    return params.toString();
  }
  return typeof wire.body === 'string' ? wire.body : JSON.stringify(wire.body);
}
