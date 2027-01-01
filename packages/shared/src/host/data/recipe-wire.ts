import type { CallOverrides, RequestRecipe } from '../../contract/readers/data.js';
import { overrideProblemOf, recipeAuthOf, recipeProblemOf } from './recipe-rules.js';
import type { ResponseSpec } from './page-probe-response.js';
import { resolvePageRequest, type ResolvedPageRequest } from './page-request.js';

export type RecipeWireResponse = ResponseSpec;

export type RecipeWire = ResolvedPageRequest;

const MISSING_ORIGIN = '这条配方还没解析站点：缺少 origin（只写 site 的配方要先经宿主解析）';

export interface RecipeCompiler {
  problemOf(overrides: CallOverrides): string | undefined;
  resolveOf(overrides?: CallOverrides): RecipeWire;
  wireOf(overrides?: CallOverrides): RecipeWire;
}

export function recipeCompilerOf(recipe: RequestRecipe): RecipeCompiler {
  const problem = recipeProblemOf(recipe);
  if (problem !== undefined) throw new Error(problem);
  if (recipe.origin === undefined || recipe.origin === '') throw new Error(MISSING_ORIGIN);
  const origin = recipe.origin;
  const base = recipe.response;
  const auth = recipeAuthOf(recipe);
  const resolveOf = (overrides: CallOverrides = {}): RecipeWire => {
    const extra = overrides.response ?? {};
    return resolvePageRequest({
      origin,
      method: recipe.request.method,
      path: overrides.path ?? recipe.request.path,
      query: { ...(recipe.request.query ?? {}), ...(overrides.query ?? {}) },
      headers: { ...(recipe.request.headers ?? {}), ...(overrides.headers ?? {}) },
      body: overrides.body !== undefined ? overrides.body : recipe.request.body,
      contentType: recipe.request.contentType ?? 'json',
      auth,
      ...(recipe.authLoss === undefined ? {} : { authLoss: recipe.authLoss }),
      response: {
        kind: extra.kind ?? base?.kind,
        path: extra.path ?? base?.path,
        maxBytes: extra.maxBytes ?? base?.maxBytes,
      },
    });
  };
  const problemOf = (overrides: CallOverrides): string | undefined => overrideProblemOf(recipe, overrides);
  return {
    problemOf,
    resolveOf,
    wireOf: (overrides = {}) => {
      const issue = problemOf(overrides);
      if (issue !== undefined) throw new Error(issue);
      return resolveOf(overrides);
    },
  };
}

export function recipeWireOf(recipe: RequestRecipe, overrides: CallOverrides = {}): RecipeWire {
  return recipeCompilerOf(recipe).wireOf(overrides);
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
