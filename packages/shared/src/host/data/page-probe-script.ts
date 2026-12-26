import type {
  AuthLoss,
  CallOverrides,
  PlanStep,
  RecipeAuth,
  RequestPlan,
  RequestRecipe,
} from '../../contract/readers/data.js';
import {
  DEFAULT_LOOP,
  DEFAULT_MAX_BYTES,
  DEFAULT_TIMEOUT_MS,
  MAX_STEPS,
  type ManyPageRequest,
  type ManyPageShared,
  type PageProbeRequest,
  type PageResponseSpec,
} from './page-probe-types.js';
import { authOf, literal, needsToken, quote, runtimeLines, tokenLines } from './page-probe-auth.js';
import { recordOf, textOf } from './page-probe-request.js';

function responseSpecOf(response: PageResponseSpec | undefined): { readonly kind: string; readonly path: string | undefined; readonly maxBytes: number } {
  const kind = response?.kind === 'text' || response?.kind === 'bytes' || response?.kind === 'html' ? response.kind : 'json';
  return {
    kind,
    path: response?.path,
    maxBytes: response?.maxBytes ?? DEFAULT_MAX_BYTES,
  };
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

function urlFrom(origin: string | undefined, path: unknown, query: unknown): string {
  const text = typeof path === 'string' ? path : String(path ?? '');
  const base = text.startsWith('/') ? `${origin ?? ''}${text}` : text;
  const url = new URL(base);
  for (const [name, value] of Object.entries(queryRecordOf(query))) url.searchParams.set(name, String(value));
  return url.toString();
}

interface ResolvedSingle {
  readonly origin: string;
  readonly method: string;
  readonly url: string;
  readonly headers: Record<string, string>;
  readonly body: unknown;
  readonly hasBodyValue: boolean;
  readonly contentType: 'json' | 'form';
  readonly response: { readonly kind: string; readonly path: string | undefined; readonly maxBytes: number };
  readonly auth: RecipeAuth;
  readonly authLoss: AuthLoss | undefined;
}

function singleOf(request: PageProbeRequest | RequestRecipe, overrides: CallOverrides): ResolvedSingle {
  const raw = request as unknown as Record<string, unknown>;
  const nested = recordOf(raw['request']);
  if (nested !== undefined) {
    const recipe = request as RequestRecipe;
    const origin = textOf(raw['origin']);
    if (origin === '') throw new Error('这条配方还没解析站点：缺少 origin（只写 site 的配方要先经宿主解析）');
    const auth = authOf(recipe.auth);
    const body = overrides.body !== undefined ? overrides.body : recipe.request.body;
    const response = responseSpecOf({
      ...(recipe.response ?? {}),
      ...(overrides.response ?? {}),
    });
    return {
      origin,
      method: recipe.request.method,
      url: urlFrom(origin, overrides.path ?? recipe.request.path, {
        ...(recipe.request.query ?? {}),
        ...(overrides.query ?? {}),
      }),
      headers: { ...(recipe.request.headers ?? {}), ...(overrides.headers ?? {}) },
      body,
      hasBodyValue: body !== undefined,
      contentType: recipe.request.contentType ?? 'json',
      response,
      auth,
      authLoss: recipe.authLoss,
    };
  }
  const rawOrigin = textOf(raw['origin']);
  const method = textOf(raw['method']);
  const url = typeof raw['url'] === 'string' ? raw['url'] : urlFrom(rawOrigin === '' ? undefined : rawOrigin, raw['path'], raw['query']);
  const origin = rawOrigin === '' ? new URL(url).origin : rawOrigin;
  const body = raw['body'];
  const contentType = textOf(raw['contentType']) === 'form' ? 'form' : 'json';
  const auth = authOf(raw['auth'] as RecipeAuth | undefined);
  return {
    origin,
    method,
    url,
    headers: headersRecordOf(raw['headers']),
    body,
    hasBodyValue: body !== undefined,
    contentType,
    response: responseSpecOf(raw['response'] as PageResponseSpec | undefined),
    auth,
    authLoss: raw['authLoss'] as AuthLoss | undefined,
  };
}

export function singlePageScriptOf(request: PageProbeRequest | RequestRecipe, overrides: CallOverrides = {}): string {
  const spec = singleOf(request, overrides);
  const auth = spec.auth;
  const needs = needsToken(auth);
  const place = auth.kind === 'none' ? undefined : auth.place;
  const bodyPlace = place?.in === 'body' ? place : undefined;
  const hasBody = spec.hasBodyValue || bodyPlace !== undefined;
  const lines: string[] = [];
  lines.push('(async () => {');
  lines.push(`  if (location.origin !== ${quote(spec.origin)}) return { ok: false, code: "not-on-site" };`);
  lines.push(...runtimeLines(spec.authLoss));
  lines.push(...tokenLines(auth, spec.origin));
  lines.push(`  const headers = ${literal(spec.headers)};`);
  if (place?.in === 'header' && needs) {
    lines.push(`  headers[${quote(place.name)}] = ${quote(place.prefix ?? '')} + token;`);
  }
  if (hasBody) {
    if (spec.contentType === 'form') {
      lines.push(`  const body = new URLSearchParams(${literal(spec.body ?? {})});`);
      if (bodyPlace !== undefined && needs) lines.push(`  body.set(${quote(bodyPlace.field)}, token);`);
    } else {
      lines.push(`  let body = ${literal(spec.body ?? {})};`);
      if (bodyPlace !== undefined && needs) lines.push(`  set(body, ${quote(bodyPlace.field)}, token);`);
      lines.push('  if (typeof body !== "string") body = JSON.stringify(body);');
    }
  }
  lines.push(`  let url = ${quote(spec.url)};`);
  if (place?.in === 'query' && needs) {
    lines.push(
      `  url += (url.indexOf("?") === -1 ? "?" : "&") + ${quote(`${place.name}=`)} + encodeURIComponent(token);`,
    );
  }
  const response = `{ kind: ${quote(spec.response.kind)}, path: ${spec.response.path === undefined ? 'undefined' : quote(spec.response.path)}, maxBytes: ${String(spec.response.maxBytes)} }`;
  lines.push(
    `  const got = await probe({ method: ${quote(spec.method)}, url: url, headers: headers, contentType: ${quote(spec.contentType)}${hasBody ? ', body: body' : ''}, response: ${response} });`,
  );
  lines.push('  if (!got.ok) return { ok: false, code: got.code, message: got.message };');
  lines.push('  if (got.kind === "text") return { ok: true, text: got.value };');
  lines.push('  return { ok: true, data: got.value };');
  lines.push('})()');
  return lines.join('\n');
}

export function manyPageScriptOf(requests: readonly ManyPageRequest[], shared: ManyPageShared = {}): string {
  const first = requests[0];
  const givenOrigin = shared.origin ?? first?.origin ?? '';
  const origin = givenOrigin === '' && typeof first?.url === 'string' && first.url !== '' ? new URL(first.url).origin : givenOrigin;
  const auth = authOf(shared.auth ?? first?.auth);
  const authLoss = shared.authLoss !== undefined ? shared.authLoss : first?.authLoss;
  const needs = needsToken(auth);
  const place = auth.kind === 'none' ? undefined : auth.place;
  const lines: string[] = [];
  lines.push('(async () => {');
  lines.push(`  if (location.origin !== ${quote(origin)}) return { ok: false, code: "not-on-site" };`);
  lines.push(...runtimeLines(authLoss));
  lines.push(...tokenLines(auth, origin));
  lines.push(`  const headers = ${literal(shared.headers ?? {})};`);
  if (place?.in === 'header' && needs) {
    lines.push(`  headers[${quote(place.name)}] = ${quote(place.prefix ?? '')} + token;`);
  }
  if (place?.in === 'query' && needs) {
    lines.push(
      `  const withToken = (url) => url + (url.indexOf("?") === -1 ? "?" : "&") + ${quote(`${place.name}=`)} + encodeURIComponent(token);`,
    );
  } else {
    lines.push('  const withToken = (url) => url;');
  }
  lines.push('  const results = {};');
  lines.push('  await Promise.all([');
  for (const one of requests) {
    const response = responseSpecOf(one.response);
    const url = one.url ?? urlFrom(origin === '' ? undefined : origin, one.path, one.query);
    const responseLiteral = `{ kind: ${quote(response.kind)}, path: ${response.path === undefined ? 'undefined' : quote(response.path)}, maxBytes: ${String(response.maxBytes)} }`;
    const headersArg =
      one.headers === undefined || Object.keys(one.headers).length === 0
        ? 'headers'
        : `Object.assign({}, headers, ${literal(one.headers)})`;
    lines.push(
      `    probe({ method: "GET", url: withToken(${quote(url)}), headers: ${headersArg}, contentType: "json", response: ${responseLiteral} }).then((result) => { results[${quote(one.name)}] = result.ok ? (result.kind === "text" ? { ok: true, text: result.value } : { ok: true, data: result.value }) : { ok: false, code: result.code, message: result.message }; }),`,
    );
  }
  lines.push('  ]);');
  lines.push('  return { ok: true, results };');
  lines.push('})()');
  return lines.join('\n');
}

function outputOf(step: PlanStep): string {
  const kind = step.response?.kind ?? 'json';
  const maxBytes = step.response?.maxBytes ?? DEFAULT_MAX_BYTES;
  const path = step.response?.path;
  const selector = step.response?.selector;
  const fields = step.response?.fields;
  return `{ kind: ${quote(kind)}, path: ${path === undefined ? 'undefined' : quote(path)}, maxBytes: ${String(maxBytes)}, selector: ${selector === undefined ? 'undefined' : quote(selector)}, fields: ${fields === undefined ? 'undefined' : JSON.stringify(fields)} }`;
}

function loopOf(step: PlanStep): string {
  if (step.repeat !== undefined) {
    const repeat = {
      over: step.repeat.over,
      as: step.repeat.as ?? 'item',
      max: step.repeat.max ?? DEFAULT_LOOP,
    };
    return `repeat: ${JSON.stringify(repeat)}, while: undefined`;
  }
  if (step.while !== undefined) {
    const whilePlan = { ...step.while, max: step.while.max ?? DEFAULT_LOOP };
    return `repeat: undefined, while: ${JSON.stringify(whilePlan)}`;
  }
  return 'repeat: undefined, while: undefined';
}

function stepLiteral(step: PlanStep): string {
  const bodyPart = step.request.body === undefined ? '' : `, body: ${JSON.stringify(step.request.body)}`;
  return (
    `      { name: ${quote(step.name)}, method: ${quote(step.request.method)}, path: ${quote(step.request.path)}, ` +
    `query: ${JSON.stringify(step.request.query ?? {})}, headers: ${JSON.stringify(step.request.headers ?? {})}${bodyPart}, ` +
    `contentType: ${quote(step.request.contentType ?? 'json')}, ` +
    `response: ${outputOf(step)}, ${loopOf(step)} }`
  );
}

export function planPageScriptOf(
  plan: RequestPlan,
  prior: Readonly<Record<string, { readonly value: unknown }>> = {},
): string {
  const originText = typeof plan.origin === 'string' ? plan.origin.trim() : '';
  if (originText === '') {
    throw new Error('这份计划还没解析站点：缺少 origin（只写 site 的计划要先经宿主解析）');
  }
  const origin = new URL(originText).origin;
  const timeoutMs = plan.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const steps = plan.steps.map(stepLiteral).join(',\n');
  return [
    '(async () => {',
    `  if (location.origin !== ${quote(origin)}) return { ok: false, code: "not-on-site" };`,
    '  const clock = () => new Date().getTime();',
    ...runtimeLines(plan.authLoss),
    '  const subst = (value, done, vars) => {',
    '    if (typeof value === "string") {',
    '      let missing = null;',
    '      const text = value.replace(/\\{\\{\\s*([A-Za-z0-9_]+(?:\\.[A-Za-z0-9_]+)*)\\s*\\}\\}/g, (all, path) => {',
    '        const got = pick(Object.assign({}, done, vars), path);',
    '        if (got === undefined || got === null) { if (missing === null) missing = path; return all; }',
    '        if (typeof got === "object") { if (missing === null) missing = path + "（对象）"; return all; }',
    '        return String(got);',
    '      });',
    '      return { value: text, missing: missing };',
    '    }',
    '    if (Array.isArray(value)) {',
    '      let missing = null;',
    '      const out = value.map((one) => { const got = subst(one, done, vars); if (missing === null) missing = got.missing; return got.value; });',
    '      return { value: out, missing: missing };',
    '    }',
    '    if (value !== null && typeof value === "object") {',
    '      let missing = null;',
    '      const out = {};',
    '      for (const key of Object.keys(value)) { const got = subst(value[key], done, vars); if (missing === null) missing = got.missing; out[key] = got.value; }',
    '      return { value: out, missing: missing };',
    '    }',
    '    return { value: value, missing: null };',
    '  };',
    '  const itemsOf = (value, max) => {',
    '    if (typeof value !== "string") return null;',
    '    const parts = value.split("..");',
    '    if (parts.length !== 2) return null;',
    '    if (!/^\\d+$/.test(parts[0].trim()) || !/^\\d+$/.test(parts[1].trim())) return null;',
    '    const from = Number(parts[0]);',
    '    const to = Number(parts[1]);',
    '    if (!Number.isInteger(from) || !Number.isInteger(to)) return null;',
    '    if (to < from) return [];',
    '    if (to - from + 1 > max) return new Array(max + 1).fill(0);',
    '    const out = [];',
    '    for (let at = from; at <= to; at += 1) out.push(at);',
    '    return out;',
    '  };',
    `  const prior = ${JSON.stringify(prior)};`,
    '  const steps = [',
    steps,
    '  ];',
    '  if (steps.length === 0) return { ok: true, steps: {} };',
    `  if (steps.length > ${String(MAX_STEPS)}) return { ok: false, code: "too-many-steps", message: "一次最多 ${String(MAX_STEPS)} 步" };`,
    `  const deadline = clock() + ${String(timeoutMs)} - 500;`,
    '  const done = {};',
    '  const results = {};',
    '  const fail = (name, code, message, started) => {',
    '    results[name] = { ok: false, code: code, message: message, elapsedMs: clock() - started };',
    '  };',
    '  const runOnce = async (step, vars) => {',
    '    const substituted = subst({ path: step.path, query: step.query, headers: step.headers, body: step.body }, done, vars);',
    '    if (substituted.missing !== null) return { ok: false, code: "ref-missing", message: "引用取不到：" + substituted.missing };',
    '    const request = substituted.value;',
    '    const raw = String(request.path).trim();',
    '    const url = new URL(raw, location.origin);',
    '    for (const key of Object.keys(request.query || {})) url.searchParams.set(key, String(request.query[key]));',
    '    const left = deadline - clock();',
    '    if (left <= 0) return { ok: false, code: "timeout", message: "读超时" };',
    '    const signal = typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(Math.max(1, left)) : undefined;',
    '    const headers = Object.assign({}, request.headers || {});',
    '    const body = bodyOf(request.body, step.contentType);',
    '    let got;',
    '    try {',
    '      got = await probe({ method: step.method, url: url.toString(), headers: headers, body: body, contentType: step.contentType, response: step.response, signal: signal, timeout: true });',
    '    } catch (error) {',
    '      const timeout = error !== null && typeof error === "object" && error.name === "TimeoutError";',
    '      got = { ok: false, code: timeout ? "timeout" : "parse", message: String(error) };',
    '    }',
    '    if (!got.ok) return got;',
    '    return { ok: true, value: got.value, raw: got.raw };',
    '  };',
    '  for (const step of steps) {',
    '    const started = clock();',
    '    if (Object.prototype.hasOwnProperty.call(prior, step.name)) {',
    '      const hit = prior[step.name];',
    '      done[step.name] = hit.value;',
    '      results[step.name] = { ok: true, value: hit.value, elapsedMs: 0 };',
    '      continue;',
    '    }',
    '    if (clock() >= deadline) { fail(step.name, "timeout", "读超时", started); break; }',
    '    if (step.while !== undefined) {',
    '      const out = [];',
    '      let broken = false;',
    '      for (let page = 1; page <= step.while.max; page += 1) {',
    '        if (clock() >= deadline) { fail(step.name, "timeout", "读超时", started); broken = true; break; }',
    '        const got = await runOnce(step, { page: page, index: page - 1 });',
    '        if (!got.ok) { fail(step.name, got.code, got.message, started); broken = true; break; }',
    '        out.push(got.value);',
    '        if (pick(got.raw, step.while.path) === step.while.equals) {',
    '          done[step.name] = out;',
    '          results[step.name] = { ok: true, value: out, elapsedMs: clock() - started };',
    '          break;',
    '        }',
    '        if (page === step.while.max) {',
    '          fail(step.name, "too-many-iterations", "循环 " + step.while.max + " 次还没到终止条件", started);',
    '          broken = true;',
    '        }',
    '      }',
    '      if (broken) break;',
    '      continue;',
    '    }',
    '    if (step.repeat !== undefined) {',
    '      const over = subst(step.repeat.over, done, {});',
    '      if (over.missing !== null) { fail(step.name, "ref-missing", "引用取不到：" + over.missing, started); break; }',
    '      const items = itemsOf(over.value, step.repeat.max);',
    '      if (items === null) { fail(step.name, "repeat-invalid", "repeat.over 要是数字区间（如 1..12）", started); break; }',
    '      if (items.length > step.repeat.max) { fail(step.name, "too-many-iterations", "repeat 超过 " + step.repeat.max + " 项", started); break; }',
    '      const out = [];',
    '      let broken = false;',
    '      for (let index = 0; index < items.length; index += 1) {',
    '        const vars = {};',
    '        vars[step.repeat.as] = items[index];',
    '        vars.index = index;',
    '        vars.page = index + 1;',
    '        if (clock() >= deadline) { fail(step.name, "timeout", "读超时", started); broken = true; break; }',
    '        const got = await runOnce(step, vars);',
    '        if (!got.ok) { fail(step.name, got.code, got.message, started); broken = true; break; }',
    '        out.push(got.value);',
    '      }',
    '      if (broken) break;',
    '      done[step.name] = out;',
    '      results[step.name] = { ok: true, value: out, elapsedMs: clock() - started };',
    '      continue;',
    '    }',
    '    const got = await runOnce(step, {});',
    '    if (!got.ok) { fail(step.name, got.code, got.message, started); break; }',
    '    done[step.name] = got.value;',
    '    results[step.name] = { ok: true, value: got.value, elapsedMs: clock() - started };',
    '  }',
    '  return { ok: true, steps: results };',
    '})()',
  ].join('\n');
}
