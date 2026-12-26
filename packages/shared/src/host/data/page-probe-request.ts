import { pathSegmentsProblem } from '../../contract/guards.js';
import {
  CONTENT_TYPES,
  CREDENTIAL_HEADERS,
  IDENT,
  MAX_LOOP,
  MAX_MAX_BYTES,
  METHODS,
  REF,
  type PageProblem,
  type PageProbeContext,
} from './page-probe-types.js';

export function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

export function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function primitiveValue(value: unknown): boolean {
  return value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}

function refsOf(value: unknown, acc: string[] = []): string[] {
  if (typeof value === 'string') {
    for (const hit of value.matchAll(REF)) acc.push(hit[1] ?? '');
    return acc;
  }
  if (Array.isArray(value)) {
    for (const one of value) refsOf(one, acc);
    return acc;
  }
  if (value !== null && typeof value === 'object') {
    for (const one of Object.values(value)) refsOf(one, acc);
  }
  return acc;
}

function refsOfValues(values: readonly unknown[]): string[] {
  const acc: string[] = [];
  for (const value of values) refsOf(value, acc);
  return acc;
}

export function originProblemOf(value: unknown): string | undefined {
  const text = textOf(value);
  if (text === '') return 'origin 不能为空';
  try {
    const url = new URL(text);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'origin 只认 http(s)';
    if (url.origin !== text) return 'origin 只写到域（站点根，不带路径、不带尾斜杠）';
  } catch {
    return `origin 不是合法 URL：${text}`;
  }
  return undefined;
}

export function absoluteUrlProblemOf(value: unknown, label: string): string | undefined {
  const text = textOf(value);
  if (text === '') return `${label} 不能为空`;
  try {
    const url = new URL(text);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return `${label} 只认 http(s)`;
    if (url.hostname === '') return `${label} 要带站点名`;
  } catch {
    return `${label} 要是完整 URL（http / https 开头）`;
  }
  return undefined;
}

function relativePathProblemOf(value: unknown, label: string): string | undefined {
  const text = textOf(value);
  if (text === '') return `${label} 不能为空`;
  if (text.includes('\\')) return `${label} 里不许有反斜杠`;
  if (text.startsWith('//')) return `${label} 不许用协议相对地址`;
  if (text.includes('?') || text.includes('#')) return `${label} 不带查询 / 锚点，参数走 query`;
  if (!text.startsWith('/')) return `${label} 要以 / 开头`;
  return undefined;
}

export function requestPathProblemOf(value: unknown, origin: string | undefined, label: string): string | undefined {
  const text = textOf(value);
  const relative = relativePathProblemOf(value, label);
  if (text === '') return relative;
  if (origin === undefined) {
    return text.startsWith('/') ? relative : `${label} 要以 / 开头（只写 site 时用站内路径）`;
  }
  if (relative === undefined) return undefined;
  if (text.startsWith('/') || text.startsWith('//') || text.includes('\\') || text.includes('?') || text.includes('#')) {
    return relative;
  }
  try {
    const url = new URL(text);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return `${label} 只认 http(s)`;
    if (url.origin !== origin) return `${label} 要和 origin 同源`;
  } catch {
    return `${label} 要以 / 开头，或者是同源的绝对地址`;
  }
  return undefined;
}

export function resolvedUrlProblemOf(value: unknown, origin: string | undefined, label: string): string | undefined {
  const text = textOf(value);
  if (text === '') return `${label} 不能为空`;
  if (text.startsWith('//')) return `${label} 不许用协议相对地址`;
  if (text.startsWith('/')) {
    return origin === undefined ? undefined : absoluteUrlProblemOf(`${origin}${text}`, label);
  }
  return absoluteUrlProblemOf(text, label);
}

function queryProblemOf(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  const map = recordOf(value);
  if (map === undefined) return 'query 要是对象';
  for (const [name, entry] of Object.entries(map)) {
    if (name.trim() === '') return 'query 的键不能为空';
    if (typeof entry !== 'string' && typeof entry !== 'number' && typeof entry !== 'boolean') {
      return `query.${name} 只能是字符串 / 数字 / 布尔`;
    }
  }
  return undefined;
}

function headersProblemOf(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  const map = recordOf(value);
  if (map === undefined) return 'headers 要是对象';
  for (const [name, entry] of Object.entries(map)) {
    if (name.trim() === '') return 'headers 的键不能为空';
    if (typeof entry !== 'string') return `headers.${name} 要是字符串`;
    if (CREDENTIAL_HEADERS.includes(name.toLowerCase())) {
      return `headers 里不许写凭据头 ${name} —— 凭据走 auth.place`;
    }
  }
  return undefined;
}

export function bodyProblemOf(value: unknown, contentType: string): string | undefined {
  if (value === undefined) return undefined;
  if (contentType === 'form') {
    const map = recordOf(value);
    if (map === undefined) return 'contentType: form 时 body 要是对象';
    for (const [name, entry] of Object.entries(map)) {
      if (typeof entry !== 'string') return `contentType: form 时 body.${name} 要是字符串`;
    }
    return undefined;
  }
  try {
    JSON.stringify(value);
  } catch {
    return 'body 要能 JSON 序列化';
  }
  return undefined;
}

function maxBytesProblemOf(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) return 'response.maxBytes 要是正整数';
  if (value > MAX_MAX_BYTES) return `response.maxBytes 最大 ${String(MAX_MAX_BYTES)}`;
  return undefined;
}

function responsePathProblemOf(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.trim() === '') return 'response.path 不能为空';
  return pathSegmentsProblem(value, 'response.path');
}

export function requestNameProblemOf(value: unknown, label: string): string | undefined {
  if (typeof value !== 'string' || !IDENT.test(value)) return `${label} 要是字母开头的标识符`;
  return undefined;
}

function responseProblemsOf(
  value: unknown,
  mode: 'recipe' | 'call' | 'plan-step',
  repeat: unknown,
  whileValue: unknown,
): PageProblem[] {
  if (value === undefined) return [];
  const box = recordOf(value);
  if (box === undefined) return [{ path: 'response', problem: 'response 要是对象' }];
  const problems: PageProblem[] = [];
  if (mode === 'plan-step') {
    const kindText = textOf(box['kind']);
    const kind = kindText === '' ? 'json' : kindText;
    if (kindText !== '' && kind !== 'json' && kind !== 'text' && kind !== 'bytes' && kind !== 'html') {
      problems.push({ path: 'response.kind', problem: 'response.kind 只认 json / text / bytes / html' });
    }
    if (kind === 'html') {
      const selector = box['selector'];
      if (typeof selector !== 'string' || selector.trim() === '') {
        problems.push({ path: 'response.selector', problem: 'html 响应要写 selector' });
      }
      if (box['path'] !== undefined) {
        problems.push({ path: 'response.path', problem: 'html 响应用 selector，不要再写 path' });
      }
      if (box['maxBytes'] !== undefined) {
        problems.push({ path: 'response.maxBytes', problem: 'html 响应不支持 maxBytes' });
      }
      const fields = recordOf(box['fields']);
      for (const [name, selectorOne] of Object.entries(fields ?? {})) {
        if (typeof selectorOne !== 'string' || selectorOne.trim() === '') {
          problems.push({ path: `response.fields.${name}`, problem: 'fields 的选择器不能为空' });
        }
      }
    } else if (box['selector'] !== undefined || box['fields'] !== undefined) {
      problems.push({ path: 'response', problem: 'selector / fields 只用于 html 响应' });
    }
    if (box['saveAs'] !== undefined) {
      if (repeat !== undefined || whileValue !== undefined) {
        problems.push({ path: 'response.saveAs', problem: 'saveAs 与分页只能给一个' });
      }
      if (box['saveAs'] !== 'attachment') {
        problems.push({ path: 'response.saveAs', problem: 'saveAs 目前只支持 attachment' });
      }
      if (kind !== 'bytes') {
        problems.push({ path: 'response.saveAs', problem: 'saveAs 只用于 bytes 响应' });
      }
    }
    const pathIssue = responsePathProblemOf(box['path']);
    if (pathIssue !== undefined) problems.push({ path: 'response.path', problem: pathIssue });
    const maxIssue = maxBytesProblemOf(box['maxBytes']);
    if (maxIssue !== undefined) problems.push({ path: 'response.maxBytes', problem: maxIssue });
    return problems;
  }
  const kindText = textOf(box['kind']);
  if (mode === 'recipe' || box['kind'] !== undefined) {
    if (kindText !== 'json' && kindText !== 'text') {
      problems.push({ path: 'response.kind', problem: 'response.kind 只认 json / text' });
    }
  }
  const pathIssue = responsePathProblemOf(box['path']);
  if (pathIssue !== undefined) problems.push({ path: 'response.path', problem: pathIssue });
  const maxIssue = maxBytesProblemOf(box['maxBytes']);
  if (maxIssue !== undefined) problems.push({ path: 'response.maxBytes', problem: maxIssue });
  return problems;
}

function requestFieldProblems(
  request: Record<string, unknown>,
  options: {
    readonly origin: string | undefined;
    readonly method: unknown;
    readonly contentType: unknown;
    readonly requireMethod?: boolean;
    readonly requirePath?: boolean;
  },
  problems: PageProblem[],
): void {
  const methodText = textOf(options.method);
  if (options.requireMethod !== false) {
    if (!METHODS.includes(methodText)) {
      problems.push({ path: 'request.method', problem: `request.method 只认 ${METHODS.join(' / ')}` });
    }
  }
  if (options.requirePath !== false || request['path'] !== undefined) {
    const pathIssue = requestPathProblemOf(request['path'], options.origin, 'request.path');
    if (pathIssue !== undefined) problems.push({ path: 'request.path', problem: pathIssue });
  }
  const queryIssue = queryProblemOf(request['query']);
  if (queryIssue !== undefined) problems.push({ path: 'request.query', problem: queryIssue });
  const headersIssue = headersProblemOf(request['headers']);
  if (headersIssue !== undefined) problems.push({ path: 'request.headers', problem: headersIssue });
  const contentTypeText = textOf(request['contentType']);
  if (contentTypeText !== '' && !CONTENT_TYPES.includes(contentTypeText)) {
    problems.push({ path: 'request.contentType', problem: `request.contentType 只认 ${CONTENT_TYPES.join(' / ')}` });
  }
  const bodyContentType = contentTypeText === 'form' || textOf(options.contentType) === 'form' ? 'form' : 'json';
  const bodyIssue = bodyProblemOf(request['body'], bodyContentType);
  if (bodyIssue !== undefined) problems.push({ path: 'request.body', problem: bodyIssue });
  if (request['body'] !== undefined && methodText === 'GET') {
    problems.push({ path: 'request.body', problem: 'GET 不带 body' });
  }
}

function planStepProblems(box: Record<string, unknown>, context: PageProbeContext): PageProblem[] {
  const problems: PageProblem[] = [];
  const name = box['name'];
  const nameIssue = requestNameProblemOf(name, 'name');
  if (nameIssue !== undefined) problems.push({ path: 'name', problem: nameIssue });
  if (name === 'page' || name === 'index') {
    problems.push({ path: 'name', problem: 'page / index 是内置的序号变量，不能当步骤名' });
  }
  if (typeof name === 'string' && context.names?.has(name)) {
    problems.push({ path: 'name', problem: `步骤名重复：${name}` });
  }
  const request = recordOf(box['request']);
  if (request === undefined) {
    problems.push({ path: 'request', problem: 'request 要是对象' });
    return problems;
  }
  const stepOriginText = context.origin !== undefined ? context.origin : textOf(box['origin']);
  const stepOrigin = stepOriginText === '' ? undefined : stepOriginText;
  const repeatValue = box['repeat'];
  const whileValue = box['while'];
  requestFieldProblems(
    request,
    { origin: stepOrigin, method: request['method'], contentType: request['contentType'] },
    problems,
  );
  const repeatBox = recordOf(repeatValue);
  const whileBox = recordOf(whileValue);
  const locals = new Set<string>();
  if (repeatValue !== undefined || whileValue !== undefined) {
    locals.add('index');
    locals.add('page');
  }
  if (repeatValue !== undefined) {
    locals.add(typeof repeatBox?.['as'] === 'string' ? repeatBox['as'] : 'item');
  }
  const refs = refsOfValues([request['path'], request['query'], request['headers'], request['body'], repeatBox?.['over']]);
  for (const ref of refs) {
    const head = ref.split('.')[0] ?? '';
    if (head === '') problems.push({ path: '', problem: '引用里没有步骤名' });
    else if (!context.names?.has(head) && !locals.has(head)) {
      problems.push({ path: '', problem: `引用了还没出现的步骤：${head}` });
    }
  }
  if (repeatValue !== undefined && whileValue !== undefined) {
    problems.push({ path: '', problem: 'repeat 与 while 只能给一个' });
  }
  if (repeatValue !== undefined) {
    const repeat = repeatBox ?? {};
    for (const ref of refsOfValues([repeat['over']])) {
      const head = ref.split('.')[0] ?? '';
      const ownAs = typeof repeat['as'] === 'string' ? repeat['as'] : 'item';
      if (head === 'index' || head === 'page' || (head === ownAs && !context.names?.has(head))) {
        problems.push({
          path: 'repeat.over',
          problem: `repeat.over 用不了 ${head}：算区间的时候循环还没开始`,
        });
      }
    }
    if (typeof repeat['over'] !== 'string' || repeat['over'].trim() === '') {
      problems.push({ path: 'repeat.over', problem: 'repeat.over 不能为空' });
    }
    const asValue = repeat['as'] === undefined ? 'item' : String(repeat['as']);
    if (!IDENT.test(asValue)) {
      problems.push({ path: 'repeat.as', problem: 'repeat.as 要是字母开头的标识符' });
    }
    if (asValue === 'index' || asValue === 'page') {
      problems.push({ path: 'repeat.as', problem: 'repeat.as 不能用 index / page（那是内置的序号变量）' });
    }
    const max = repeat['max'];
    if (
      max !== undefined &&
      (typeof max !== 'number' || !Number.isInteger(max) || max < 1 || max > MAX_LOOP)
    ) {
      problems.push({ path: 'repeat.max', problem: `repeat.max 要在 1..${String(MAX_LOOP)}` });
    }
  }
  if (whileValue !== undefined) {
    const whileOne = whileBox ?? {};
    const whilePath = whileOne['path'];
    if (typeof whilePath !== 'string' || whilePath.trim() === '') {
      problems.push({ path: 'while.path', problem: 'while.path 不能为空' });
    }
    const pathIssue = pathSegmentsProblem(whilePath, 'while.path');
    if (pathIssue !== undefined) problems.push({ path: 'while.path', problem: pathIssue });
    if (whileOne['equals'] === undefined) {
      problems.push({ path: 'while.equals', problem: 'while.equals 不能为空' });
    } else if (!primitiveValue(whileOne['equals'])) {
      problems.push({ path: 'while.equals', problem: 'while.equals 只支持字符串 / 数字 / 布尔 / null' });
    }
    const max = whileOne['max'];
    if (
      max !== undefined &&
      (typeof max !== 'number' || !Number.isInteger(max) || max < 1 || max > MAX_LOOP)
    ) {
      problems.push({ path: 'while.max', problem: `while.max 要在 1..${String(MAX_LOOP)}` });
    }
    const responseKind = recordOf(box['response'])?.['kind'];
    if (responseKind !== undefined && responseKind !== 'json') {
      problems.push({ path: 'while', problem: 'while 只支持 json 响应' });
    }
  }
  problems.push(...responseProblemsOf(box['response'], 'plan-step', repeatValue, whileValue));
  return problems;
}

function inferMode(box: Record<string, unknown>): 'recipe' | 'plan' | 'plan-step' | 'call' {
  if (Array.isArray(box['steps'])) return 'plan';
  if ('name' in box || 'repeat' in box || 'while' in box) return 'plan-step';
  if ('request' in box || typeof box['origin'] === 'string' || typeof box['site'] === 'string') return 'recipe';
  return 'call';
}

export function requestProblemsOf(descriptor: unknown, context: PageProbeContext = {}): readonly PageProblem[] {
  const box = recordOf(descriptor);
  if (box === undefined) {
    return [{ path: '', problem: '配方要是对象' }];
  }
  const mode = context.mode ?? inferMode(box);
  const problems: PageProblem[] = [];
  const boxOrigin = box['origin'] !== undefined && textOf(box['origin']) !== '' ? box['origin'] : context.origin;
  const boxOriginText = boxOrigin === undefined ? '' : textOf(boxOrigin);
  if (mode === 'plan' || mode === 'recipe') {
    const siteText = textOf(box['site']);
    if (box['site'] !== undefined && siteText === '') problems.push({ path: 'site', problem: 'site 不能为空' });
    if (boxOriginText === '' && siteText === '') {
      problems.push({
        path: 'origin',
        problem: `${mode === 'recipe' ? '配方' : '计划'}要有 origin 或 site 至少一个`,
      });
    } else if (boxOriginText !== '') {
      const originIssue = originProblemOf(boxOrigin);
      if (originIssue !== undefined) problems.push({ path: 'origin', problem: originIssue });
    }
    if (box['loginUrl'] !== undefined) {
      const loginIssue = absoluteUrlProblemOf(box['loginUrl'], 'loginUrl');
      if (loginIssue !== undefined) problems.push({ path: 'loginUrl', problem: loginIssue });
    }
  }
  if (mode === 'plan') return problems;
  if (mode === 'plan-step') {
    return [...problems, ...planStepProblems(box, context)];
  }
  if (mode === 'recipe') {
    const nested = box['request'];
    const request = recordOf(nested);
    if (request === undefined) {
      if (nested === undefined && (box['method'] !== undefined || box['path'] !== undefined)) {
        requestFieldProblems(
          box,
          { origin: boxOriginText === '' ? undefined : boxOriginText, method: box['method'], contentType: box['contentType'] },
          problems,
        );
        problems.push(...responseProblemsOf(box['response'], 'recipe', undefined, undefined));
        return problems;
      }
      problems.push({ path: '', problem: 'request 要是对象' });
      return problems;
    }
    requestFieldProblems(
      request,
      { origin: boxOriginText === '' ? undefined : boxOriginText, method: request['method'], contentType: request['contentType'] },
      problems,
    );
    problems.push(...responseProblemsOf(box['response'], 'recipe', undefined, undefined));
    return problems;
  }
  const originText = context.origin === undefined ? textOf(box['origin']) : context.origin;
  const contentType = textOf(box['contentType']);
  requestFieldProblems(
    box,
    {
      origin: originText === '' ? undefined : originText,
      method: context.method ?? box['method'],
      contentType: contentType === '' ? context.contentType : contentType,
      requireMethod: false,
      requirePath: false,
    },
    problems,
  );
  problems.push(...responseProblemsOf(box['response'], 'call', undefined, undefined));
  return problems;
}

export function requestProblemOf(descriptor: unknown, context: PageProbeContext = {}): string | undefined {
  return requestProblemsOf(descriptor, context)[0]?.problem;
}
