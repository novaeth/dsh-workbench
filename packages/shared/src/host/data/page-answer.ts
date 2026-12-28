import type { DataError } from '../../contract/readers/data.js';
import { asRecord } from '../../contract/guards.js';
import { pageFailureOf } from './page-code.js';

const DEFAULT_SUCCESS_KEYS: readonly string[] = ['data', 'text', 'value'];

/** 一个页面结果信封读出来的结论。 */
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

/**
 * 读一个页面结果信封：成功取 data / text / value，失败取码、消息与 hint。
 * @param value 页面脚本或通道回来的原始结果。
 * @param options 成功字段、缺省页面码与是否读出 hint。
 * @returns 成功值或失败结论。
 */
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

/**
 * 把页面失败结论组装成 DataError：码归类走 pageFailureOf，缺消息用调用点的默认句子。
 * @param answer 读出来的页面结论。
 * @param options 登录地址、默认消息与默认页面码。
 * @returns 带归类、消息与可选 hint 的 DataError。
 */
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
