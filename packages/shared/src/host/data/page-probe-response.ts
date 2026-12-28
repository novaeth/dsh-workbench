import { asRecord, pathSegmentsProblem, text } from '../../contract/guards.js';
import { DEFAULT_MAX_BYTES, MAX_MAX_BYTES, type PageProblem, type PageResponseSpec } from './page-probe-types.js';

export type ResponseMode = 'recipe' | 'call' | 'plan-step';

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

function pathAndMaxProblems(box: Readonly<Record<string, unknown>>): PageProblem[] {
  const problems: PageProblem[] = [];
  const pathIssue = responsePathProblemOf(box['path']);
  if (pathIssue !== undefined) problems.push({ path: 'response.path', problem: pathIssue });
  const maxIssue = maxBytesProblemOf(box['maxBytes']);
  if (maxIssue !== undefined) problems.push({ path: 'response.maxBytes', problem: maxIssue });
  return problems;
}

export function responseProblemsOf(
  value: unknown,
  mode: ResponseMode,
  repeat?: unknown,
  whileValue?: unknown,
): PageProblem[] {
  if (value === undefined) return [];
  const box = asRecord(value);
  if (box === undefined) return [{ path: 'response', problem: 'response 要是对象' }];
  const problems: PageProblem[] = [];
  if (mode === 'plan-step') {
    const kindText = text(box['kind']);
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
      const fields = asRecord(box['fields']);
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
    problems.push(...pathAndMaxProblems(box));
    return problems;
  }
  const kindText = text(box['kind']);
  if (mode === 'recipe' || box['kind'] !== undefined) {
    if (kindText !== 'json' && kindText !== 'text') {
      problems.push({ path: 'response.kind', problem: 'response.kind 只认 json / text' });
    }
  }
  problems.push(...pathAndMaxProblems(box));
  return problems;
}

export interface ResponseSpec {
  readonly kind: string;
  readonly path: string | undefined;
  readonly maxBytes: number;
}

export function responseSpecOf(response: PageResponseSpec | undefined): ResponseSpec {
  const kind =
    response?.kind === 'text' || response?.kind === 'bytes' || response?.kind === 'html'
      ? response.kind
      : 'json';
  return { kind, path: response?.path, maxBytes: response?.maxBytes ?? DEFAULT_MAX_BYTES };
}

function quotedOrUndefined(value: string | undefined): string {
  return value === undefined ? 'undefined' : JSON.stringify(value);
}

export function responseSpecLiteralOf(spec: ResponseSpec): string {
  return `{ kind: ${JSON.stringify(spec.kind)}, path: ${quotedOrUndefined(spec.path)}, maxBytes: ${String(spec.maxBytes)} }`;
}

export function planResponseLiteralOf(response: PageResponseSpec | undefined): string {
  const kind = response?.kind ?? 'json';
  const maxBytes = response?.maxBytes ?? DEFAULT_MAX_BYTES;
  const fields = response?.fields;
  return (
    `{ kind: ${JSON.stringify(kind)}, path: ${quotedOrUndefined(response?.path)}, maxBytes: ${String(maxBytes)}, ` +
    `selector: ${quotedOrUndefined(response?.selector)}, fields: ${fields === undefined ? 'undefined' : JSON.stringify(fields)} }`
  );
}
