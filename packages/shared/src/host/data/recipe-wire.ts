import type { CallOverrides, RecipeAuth, RequestRecipe } from '../../contract/readers/data.js';
import { recipeAuthOf, recipeProblemOf } from './recipe-rules.js';
import type { ResponseSpec } from './page-probe-response.js';
import { resolvePageRequest } from './page-request.js';

export type RecipeWireResponse = ResponseSpec;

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
  const base = recipe.response;
  const extra = overrides.response ?? {};
  const resolved = resolvePageRequest(
    {
      origin: recipe.origin,
      method: recipe.request.method,
      path: overrides.path ?? recipe.request.path,
      query: { ...(recipe.request.query ?? {}), ...(overrides.query ?? {}) },
      headers: { ...(recipe.request.headers ?? {}), ...(overrides.headers ?? {}) },
      body: overrides.body !== undefined ? overrides.body : recipe.request.body,
      contentType: recipe.request.contentType ?? 'json',
      auth: recipeAuthOf(recipe),
      ...(recipe.authLoss === undefined ? {} : { authLoss: recipe.authLoss }),
      response: {
        kind: extra.kind ?? base?.kind,
        path: extra.path ?? base?.path,
        maxBytes: extra.maxBytes ?? base?.maxBytes,
      },
    },
  );
  return resolved;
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
