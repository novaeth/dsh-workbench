import type { DataError, DataErrorCode, DataFailure, DataResult } from '@dsh-workbench/shared/host-internal/data';
import type { PageAnswer } from '@dsh-workbench/shared/host-internal/data';
import { looseRecordOrUndefined as asRecord } from '@dsh-workbench/shared/host-internal/guards';
import {
  dataCodeOfPage,
  pageErrorOf,
  pageFailureOf,
  pageStatusOf,
} from '@dsh-workbench/shared/host-internal/data';
import type { BrowserReadResult } from '../browser/index.js';

export type SeamGap = 'browser-read' | 'command' | 'write';

export function seamMissingOf(gap: SeamGap): string {
  switch (gap) {
    case 'browser-read':
      return '没有执行缝，读不了浏览器';
    case 'command':
      return '没有执行缝，跑不了命令';
    case 'write':
      return '没有执行缝，写不了';
  }
}

export function failure(code: DataErrorCode, message: string, extra: Partial<DataError> = {}): DataFailure {
  return { ok: false, error: { code, message, ...extra } };
}

export function parse(text: string): DataResult<unknown> {
  try {
    return { ok: true, data: JSON.parse(text) };
  } catch {
    return failure('parse', '返回的不是 JSON', { detail: text.slice(0, 2000) });
  }
}

export { asRecord };

export function browserFailure(result: BrowserReadResult, loginUrl?: string): DataFailure {
  const pageCode = result.pageCode ?? result.code;
  const mapped = dataCodeOfPage(result.code);
  const facts = pageFailureOf(mapped === 'browser' ? pageCode : result.code, loginUrl);
  const helpUrl = result.helpUrl ?? facts.helpUrl;
  const status = pageStatusOf(result.code) ?? pageStatusOf(pageCode);
  return {
    ok: false,
    error: {
      code: facts.code,
      message: result.message,
      ...(status === undefined ? {} : { status }),
      ...(result.detail === undefined ? {} : { detail: result.detail }),
      ...(result.hint === undefined ? {} : { hint: result.hint }),
      ...(helpUrl === undefined ? {} : { helpUrl }),
      ...(pageCode === '' ? {} : { pageCode }),
    },
  };
}

export function pageFailure(pageCode: string, message: string, loginUrl?: string): DataFailure {
  const facts = pageFailureOf(pageCode, loginUrl);
  return {
    ok: false,
    error: {
      ...facts,
      message,
    },
  };
}

export function answerFailureOf(answer: PageAnswer, loginUrl?: string): DataResult<unknown> {
  const pageCode = answer.ok ? '' : answer.pageCode;
  return {
    ok: false,
    error: pageErrorOf(answer, {
      ...(loginUrl === undefined ? {} : { loginUrl }),
      defaultMessage: `读不到（${pageCode === '' ? 'unknown' : pageCode}）`,
    }),
  };
}

export function pickOf(value: unknown, path: string): unknown {
  let at: unknown = value;
  for (const key of path.split('.')) {
    const box = asRecord(at);
    if (box === undefined) return undefined;
    at = box[key];
  }
  return at;
}

export function allFailure(
  names: readonly string[],
  code: DataErrorCode,
  message: string,
  extra: Partial<DataError> = {},
): Record<string, DataResult<never>> {
  const out: Record<string, DataResult<never>> = {};
  for (const name of names) out[name] = { ok: false, error: { code, message, ...extra } };
  return out;
}
