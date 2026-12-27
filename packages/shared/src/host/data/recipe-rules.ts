import type { CallOverrides, CredentialSource, RecipeAuth, RequestRecipe } from '../../contract/readers/data.js';
import { authLossProblemsOf } from '../git/auth-loss.js';
import {
  bodyProblemOf,
  DEFAULT_MAX_BYTES,
  MAX_CALLS,
  requestNameProblemOf,
  requestProblemsOf,
  resolvedUrlProblemOf,
} from './page-probe-runtime.js';

export const DEFAULT_RECIPE_MAX_BYTES = DEFAULT_MAX_BYTES;
export const MAX_RECIPE_CALLS = MAX_CALLS;

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function sourceProblem(value: unknown, origin: string | undefined): string | undefined {
  const source = recordOf(value);
  if (source === undefined) return 'auth.source 要是对象';
  const kind = textOf(source['kind']);
  if (kind === 'cookie') return undefined;
  if (kind === 'cookieValue') {
    return textOf(source['name']) === '' ? 'auth.source.name 不能为空' : undefined;
  }
  if (kind === 'meta') {
    return textOf(source['name']) === '' ? 'auth.source.name 不能为空' : undefined;
  }
  if (kind === 'global') {
    return textOf(source['path']) === '' ? 'auth.source.path 不能为空' : undefined;
  }
  if (kind === 'storage') {
    if (textOf(source['area']) !== 'local' && textOf(source['area']) !== 'session') {
      return 'auth.source.area 只认 local / session';
    }
    return textOf(source['key']) === '' ? 'auth.source.key 不能为空' : undefined;
  }
  if (kind === 'endpoint') {
    const urlIssue = resolvedUrlProblemOf(source['url'], origin, 'auth.source.url');
    if (urlIssue !== undefined) return urlIssue;
    const method = textOf(source['method']);
    if (method !== '' && method !== 'GET' && method !== 'POST') {
      return 'auth.source.method 只认 GET / POST';
    }
    if (textOf(source['path']) === '') return 'auth.source.path（token 在返回里的位置）不能为空';
    return bodyProblemOf(source['body'], 'json');
  }
  return `不认识的 auth.source.kind：${kind === '' ? '（空）' : kind}`;
}

function placeProblem(value: unknown, source: CredentialSource | undefined): string | undefined {
  const place = recordOf(value);
  if (place === undefined) return 'auth.place 要是对象';
  const where = textOf(place['in']);
  if (where === 'cookie') {
    if (source !== undefined && source.kind !== 'cookie') {
      return '凭据不是 cookie，place.in 不能是 cookie';
    }
    return undefined;
  }
  if (where === 'header' || where === 'query') {
    if (textOf(place['name']) === '') return 'auth.place.name 不能为空';
    if (source !== undefined && source.kind === 'cookie') {
      return 'cookie 来源没有 token 可放，place.in 要写 cookie';
    }
    return undefined;
  }
  if (where === 'body') {
    if (textOf(place['field']) === '') return 'auth.place.field 不能为空';
    if (source !== undefined && source.kind === 'cookie') {
      return 'cookie 来源没有 token 可放，place.in 要写 cookie';
    }
    return undefined;
  }
  return `不认识的 auth.place.in：${where === '' ? '（空）' : where}`;
}

function authProblem(value: unknown, origin: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const auth = recordOf(value);
  if (auth === undefined) return 'auth 要是对象';
  if (textOf(auth['kind']) === 'none') {
    if (auth['source'] !== undefined || auth['place'] !== undefined) {
      return 'auth.kind: none 时不许带 source / place';
    }
    return undefined;
  }
  if (auth['kind'] !== undefined) return 'auth.kind 只认 none';
  const sourceIssue = sourceProblem(auth['source'], origin);
  if (sourceIssue !== undefined) return sourceIssue;
  return placeProblem(auth['place'], auth['source'] as CredentialSource);
}

export function recipeAuthOf(recipe: RequestRecipe): RecipeAuth {
  return recipe.auth ?? { source: { kind: 'cookie' }, place: { in: 'cookie' } };
}

function overrideProblemOf(recipe: RequestRecipe, overrides: CallOverrides): string | undefined {
  const originText = typeof recipe.origin === 'string' ? recipe.origin.trim() : '';
  const problems = requestProblemsOf(overrides, {
    mode: 'call',
    origin: originText === '' ? undefined : originText,
    method: recipe.request?.method,
    contentType: recipe.request?.contentType ?? 'json',
  });
  if (problems.length > 0) return problems[0]!.problem;
  const auth = recipeAuthOf(recipe);
  const place = auth.kind === 'none' ? undefined : auth.place;
  if (place?.in === 'body' && overrides.body !== undefined && recordOf(overrides.body) === undefined) {
    return 'auth.place 是 body 时 overrides.body 要是对象';
  }
  return undefined;
}

export function recipeProblemOf(recipe: unknown, overrides?: CallOverrides): string | undefined {
  const box = recordOf(recipe);
  if (box === undefined) return '配方要是对象';
  const shared = requestProblemsOf(box, { mode: 'recipe' });
  if (shared.length > 0) return shared[0]!.problem;
  if (box['session'] !== undefined && textOf(box['session']) === '') return 'session 不能为空';
  if (box['timeoutMs'] !== undefined) {
    const timeout = box['timeoutMs'];
    if (typeof timeout !== 'number' || !Number.isInteger(timeout) || timeout <= 0) {
      return 'timeoutMs 要是正整数';
    }
  }
  if (box['authLoss'] !== undefined) {
    const issue = authLossProblemsOf('authLoss', box['authLoss'])[0];
    if (issue !== undefined) {
      return issue.problem.startsWith(issue.path) ? issue.problem : `${issue.path}: ${issue.problem}`;
    }
  }
  const originText = textOf(box['origin']);
  const authIssue = authProblem(box['auth'], originText === '' ? undefined : originText);
  if (authIssue !== undefined) return authIssue;
  const request = recordOf(box['request']);
  const authBox = recordOf(box['auth']);
  const place = authBox === undefined ? undefined : recordOf(authBox['place']);
  if (
    request !== undefined &&
    place !== undefined &&
    textOf(place['in']) === 'body' &&
    request['body'] !== undefined &&
    recordOf(request['body']) === undefined
  ) {
    return 'auth.place 是 body 时 request.body 要是对象';
  }
  if (overrides === undefined) return undefined;
  return overrideProblemOf(recipe as RequestRecipe, overrides);
}

export function callsProblemOf(recipe: unknown, calls: unknown): string | undefined {
  const recipeIssue = recipeProblemOf(recipe);
  if (recipeIssue !== undefined) return recipeIssue;
  const box = recordOf(calls);
  if (box === undefined) return 'calls 要是对象，键就是结果名';
  const names = Object.keys(box);
  if (names.length === 0) return 'calls 不能为空';
  if (names.length > MAX_RECIPE_CALLS) return `一次最多 ${MAX_RECIPE_CALLS} 条 calls`;
  const recipeValue = recipe as RequestRecipe;
  for (const name of names) {
    if (name.trim() === '') return 'calls 的键不能为空';
    const nameIssue = requestNameProblemOf(name, `calls.${name}`);
    if (nameIssue !== undefined) return nameIssue;
    if (recordOf(box[name]) === undefined) return `calls.${name} 要是对象`;
    const issue = overrideProblemOf(recipeValue, box[name] as CallOverrides);
    if (issue !== undefined) return `calls.${name}：${issue}`;
  }
  return undefined;
}
