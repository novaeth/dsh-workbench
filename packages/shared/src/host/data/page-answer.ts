import type { DataError } from '../../contract/readers/data.js';
import { asRecord, rawText } from '../../contract/guards.js';
import { pageFailureOf } from './page-code.js';
import { PAGE_FIELD, PAGE_SUCCESS_KEYS } from './page-probe-protocol.js';

export type PageAnswer =
  | { readonly ok: true; readonly data: unknown }
  | {
      readonly ok: false;
      readonly pageCode: string;
      readonly message?: string;
      readonly hint?: string;
    };

function nonEmptyOf(value: unknown): string | undefined {
  const raw = rawText(value);
  return raw === '' ? undefined : raw;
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
  if (record[PAGE_FIELD.ok] === true) {
    const keys = options.successKeys ?? PAGE_SUCCESS_KEYS;
    for (const key of keys) {
      if (Object.hasOwn(record, key)) return { ok: true, data: record[key] };
    }
    return { ok: false, pageCode: defaultPageCode };
  }
  const rawCode = record[PAGE_FIELD.code];
  const pageCode = typeof rawCode === 'string' ? rawCode : defaultPageCode;
  const message = nonEmptyOf(record[PAGE_FIELD.message]);
  const hint = options.includeHint === false ? undefined : nonEmptyOf(record[PAGE_FIELD.hint]);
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
