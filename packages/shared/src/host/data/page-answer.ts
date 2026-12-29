import type { DataError } from '../../contract/readers/data.js';
import { asRecord } from '../../contract/guards.js';
import { pageFailureOf } from './page-code.js';

const DEFAULT_SUCCESS_KEYS: readonly string[] = ['data', 'text', 'value'];


export type PageAnswer =
  | { readonly ok: true; readonly data: unknown }
  | {
      readonly ok: false;
      readonly pageCode: string;
      readonly message?: string;
      readonly hint?: string;
    };

function nonEmptyOf(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}


export function readPageAnswer(
  value: unknown,
  options: {
    readonly successKeys?: readonly string[];
    readonly defaultPageCode?: string | undefined;
    readonly includeHint?: boolean | undefined;
  } = {},
): PageAnswer {
  const record = asRecord(value);
  const defaultPageCode = options.defaultPageCode ?? '';
  if (record === undefined) return { ok: false, pageCode: defaultPageCode };
  if (record['ok'] === true) {
    const keys = options.successKeys ?? DEFAULT_SUCCESS_KEYS;
    for (const key of keys) {
      if (Object.hasOwn(record, key)) return { ok: true, data: record[key] };
    }
    return { ok: false, pageCode: defaultPageCode };
  }
  const pageCode = typeof record['code'] === 'string' ? record['code'] : defaultPageCode;
  const message = nonEmptyOf(record['message']);
  const hint = options.includeHint === false ? undefined : nonEmptyOf(record['hint']);
  return {
    ok: false,
    pageCode,
    ...(message === undefined ? {} : { message }),
    ...(hint === undefined ? {} : { hint }),
  };
}


export function pageErrorOf(
  answer: PageAnswer,
  options: {
    readonly loginUrl?: string | undefined;
    readonly defaultMessage: string;
    readonly defaultPageCode?: string | undefined;
  },
): DataError {
  const pageCode = !answer.ok && answer.pageCode !== '' ? answer.pageCode : (options.defaultPageCode ?? '');
  const facts = pageFailureOf(pageCode, options.loginUrl);
  const message = !answer.ok && answer.message !== undefined ? answer.message : options.defaultMessage;
  const hint = answer.ok ? undefined : answer.hint;
  return {
    ...facts,
    message,
    ...(hint === undefined ? {} : { hint }),
  };
}
