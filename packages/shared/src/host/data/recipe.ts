import type { CallOverrides, RecipeAuth, RecipeCalls, RequestRecipe } from '../../contract/readers/data.js';
import { callsProblemOf, DEFAULT_RECIPE_MAX_BYTES, recipeProblemOf } from './recipe-rules.js';
import { manyPageScriptOf, singlePageScriptOf, type ManyPageRequest } from './page-probe-runtime.js';

export interface RecipeDescription {
  readonly method: string;
  readonly url: string;
  readonly body?: unknown;
  readonly auth?:
    | {
        readonly source: string;
        readonly place: string;
        readonly name?: string;
      }
    | undefined;
}


function authOf(recipe: RequestRecipe): RecipeAuth {
  return recipe.auth ?? { source: { kind: 'cookie' }, place: { in: 'cookie' } };
}

function mergedHeaders(recipe: RequestRecipe, overrides: CallOverrides): Record<string, string> {
  return { ...(recipe.request.headers ?? {}), ...(overrides.headers ?? {}) };
}

function mergedQuery(recipe: RequestRecipe, overrides: CallOverrides): Record<string, string> {
  const query: Record<string, string> = {};
  for (const [name, value] of Object.entries(recipe.request.query ?? {})) query[name] = String(value);
  for (const [name, value] of Object.entries(overrides.query ?? {})) query[name] = String(value);
  return query;
}

function baseUrlOf(recipe: RequestRecipe, overrides: CallOverrides): string {
  const path = overrides.path ?? recipe.request.path;
  return path.startsWith('/') ? `${originOf(recipe)}${path}` : path;
}

function originOf(recipe: RequestRecipe): string {
  if (recipe.origin === undefined || recipe.origin === '') {
    throw new Error('这条配方还没解析站点：缺少 origin（只写 site 的配方要先经宿主解析）');
  }
  return recipe.origin;
}

function urlOf(recipe: RequestRecipe, overrides: CallOverrides): string {
  const url = new URL(baseUrlOf(recipe, overrides));
  for (const [name, value] of Object.entries(mergedQuery(recipe, overrides))) {
    url.searchParams.set(name, value);
  }
  return url.toString();
}

function responseOf(
  recipe: RequestRecipe,
  overrides: CallOverrides,
): { kind: 'json' | 'text'; path: string | undefined; maxBytes: number } {
  const base = recipe.response;
  const extra = overrides.response ?? {};
  return {
    kind: extra.kind ?? base?.kind ?? 'json',
    path: extra.path ?? base?.path,
    maxBytes: extra.maxBytes ?? base?.maxBytes ?? DEFAULT_RECIPE_MAX_BYTES,
  };
}

function bodyOf(recipe: RequestRecipe, overrides: CallOverrides): unknown {
  return overrides.body !== undefined ? overrides.body : recipe.request.body;
}

export function scriptOf(recipe: RequestRecipe, overrides: CallOverrides = {}): string {
  const problem = recipeProblemOf(recipe, overrides);
  if (problem !== undefined) throw new Error(problem);
  const origin = originOf(recipe);
  const auth = authOf(recipe);
  const body = bodyOf(recipe, overrides);
  const contentType = recipe.request.contentType ?? 'json';
  return singlePageScriptOf({
    origin,
    method: recipe.request.method,
    url: urlOf(recipe, overrides),
    headers: mergedHeaders(recipe, overrides),
    ...(body === undefined ? {} : { body }),
    contentType,
    response: responseOf(recipe, overrides),
    auth,
    ...(recipe.authLoss === undefined ? {} : { authLoss: recipe.authLoss }),
  });
}

export function describeRecipe(recipe: RequestRecipe, overrides: CallOverrides = {}): RecipeDescription {
  const problem = recipeProblemOf(recipe, overrides);
  if (problem !== undefined) throw new Error(problem);
  const auth = authOf(recipe);
  const body = bodyOf(recipe, overrides);
  const placement = auth.kind === 'none' ? undefined : auth.place;
  const name =
    placement === undefined || placement.in === 'cookie'
      ? undefined
      : placement.in === 'body'
        ? placement.field
        : placement.name;
  return {
    method: recipe.request.method,
    url: urlOf(recipe, overrides),
    ...(body === undefined ? {} : { body }),
    ...(placement === undefined
      ? {}
      : {
          auth: {
            source: auth.kind === 'none' ? 'none' : auth.source.kind,
            place: placement.in,
            ...(name === undefined ? {} : { name }),
          },
        }),
  };
}


export function scriptOfMany(recipe: RequestRecipe, calls: RecipeCalls): string {
  const problem = callsProblemOf(recipe, calls);
  if (problem !== undefined) throw new Error(problem);
  if (recipe.request.method !== 'GET') throw new Error('批量读只认 GET，写一条一条走 submit');
  const origin = originOf(recipe);
  const auth = authOf(recipe);
  const place = auth.kind === 'none' ? undefined : auth.place;
  if (place?.in === 'body') throw new Error('批量读不带 body 里的凭据');
  const requests: ManyPageRequest[] = Object.entries(calls).map(([name, call]) => {
    const { kind, path, maxBytes } = responseOf(recipe, call);
    return {
      name,
      origin,
      method: 'GET',
      url: urlOf(recipe, call),
      headers: { ...(call.headers ?? {}) },
      response: { kind, path, maxBytes },
    };
  });
  return manyPageScriptOf(requests, {
    origin,
    auth,
    headers: { ...(recipe.request.headers ?? {}) },
    ...(recipe.authLoss === undefined ? {} : { authLoss: recipe.authLoss }),
  });
}
