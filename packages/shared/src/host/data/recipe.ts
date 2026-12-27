import type { CallOverrides, RecipeCalls, RequestRecipe } from '../../contract/readers/data.js';
import { callsProblemOf, recipeAuthOf } from './recipe-rules.js';
import { recipeWireOf } from './recipe-wire.js';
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

export function scriptOf(recipe: RequestRecipe, overrides: CallOverrides = {}): string {
  return singlePageScriptOf(recipeWireOf(recipe, overrides));
}

export function describeRecipe(recipe: RequestRecipe, overrides: CallOverrides = {}): RecipeDescription {
  const wire = recipeWireOf(recipe, overrides);
  const placement = wire.auth.kind === 'none' ? undefined : wire.auth.place;
  const name =
    placement === undefined || placement.in === 'cookie'
      ? undefined
      : placement.in === 'body'
        ? placement.field
        : placement.name;
  return {
    method: wire.method,
    url: wire.url,
    ...(wire.body === undefined ? {} : { body: wire.body }),
    ...(placement === undefined
      ? {}
      : {
          auth: {
            source: wire.auth.kind === 'none' ? 'none' : wire.auth.source.kind,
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
  const auth = recipeAuthOf(recipe);
  const place = auth.kind === 'none' ? undefined : auth.place;
  if (place?.in === 'body') throw new Error('批量读不带 body 里的凭据');
  const wires = Object.entries(calls).map(([name, call]) => [name, recipeWireOf(recipe, call)] as const);
  const origin = wires[0]?.[1].origin ?? '';
  const requests: ManyPageRequest[] = wires.map(([name, wire]) => ({
    name,
    origin: wire.origin,
    method: 'GET',
    url: wire.url,
    headers: { ...wire.headers },
    response: wire.response,
  }));
  return manyPageScriptOf(requests, {
    origin,
    auth: recipeAuthOf(recipe),
    headers: { ...(recipe.request.headers ?? {}) },
    ...(recipe.authLoss === undefined ? {} : { authLoss: recipe.authLoss }),
  });
}
