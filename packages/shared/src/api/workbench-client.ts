import { API_PREFIX } from '../config/constants.js';
import type { InstallFailure } from '../contract/readers/command.js';

/**
 * 宿主读口 / 写口回的错误：code 给判据分档，message 给人看，helpUrl 有就去点。
 */
export interface ApiError {
  /** 错误码；判据按它分档。 */
  readonly code: string;
  /** 给人看的那句。 */
  readonly message: string;
  /** 更细的现场；可折叠。 */
  readonly detail?: string;
  /** 一句怎么改的提示；没有不画。 */
  readonly hint?: string;
  /** 文档 / 帮助页地址；有就去点。 */
  readonly helpUrl?: string;
  /** 写失败时涉及的项目现场；有就带出去。 */
  readonly project?: unknown;
  /** 等用户批准的安装脚本所属包名；有就带出去。 */
  readonly pendingBuilds?: readonly string[];
  /** 安装类失败的结构化现场；界面据此给修法。 */
  readonly failure?: InstallFailure;
  /** 失败记录的关联号；有就带进「复制给 agent」的提示词。 */
  readonly diag?: { readonly corrId?: string };
}

/**
 * 写入失败的响应信封：读口 / 通用写口 / provision 三个发出口按它发，浏览器按它读。
 */
export interface WriteFailure {
  readonly ok: false;
  readonly error: ApiError;
  readonly diag?: { readonly corrId?: string };
  readonly journaled?: boolean;
  readonly requestId?: string;
}

/**
 * 读口 / 写口的统一响应：成了把载荷摊平在顶层，没成只有一份 WriteFailure。
 */
export type ApiResponse<T> = ({ readonly ok: true } & T) | WriteFailure;

/**
 * 把宿主回来的失败响应收成信封：字段类型不对或缺失的丢掉，形状不对的返回 undefined。
 * @param value 宿主响应体（未知来源，按不可信读取）。
 * @returns 收好的 WriteFailure（可能带领域结果里的 text）；不是失败响应时 undefined。
 */
export function writeFailureOf(value: unknown): (WriteFailure & { readonly text?: string }) | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const box = value as Record<string, unknown>;
  if (box['ok'] !== false) return undefined;
  const rawError = typeof box['error'] === 'object' && box['error'] !== null ? (box['error'] as Record<string, unknown>) : {};
  const message =
    typeof rawError['message'] === 'string' && rawError['message'] !== ''
      ? rawError['message']
      : typeof box['text'] === 'string' && box['text'] !== ''
        ? box['text']
        : '';
  const error: ApiError = {
    code: typeof rawError['code'] === 'string' && rawError['code'] !== '' ? rawError['code'] : 'failed',
    message,
  };
  const detail = typeof rawError['detail'] === 'string' ? rawError['detail'] : undefined;
  const hint = typeof rawError['hint'] === 'string' ? rawError['hint'] : undefined;
  const helpUrl = typeof rawError['helpUrl'] === 'string' && rawError['helpUrl'] !== '' ? rawError['helpUrl'] : undefined;
  const project = rawError['project'] === undefined ? undefined : rawError['project'];
  const failure = installFailureOf(rawError['failure']);
  const pendingBuilds = pendingBuildsOf(rawError['pendingBuilds']);
  const rawDiag = typeof box['diag'] === 'object' && box['diag'] !== null ? (box['diag'] as Record<string, unknown>) : undefined;
  const corrId = typeof rawDiag?.['corrId'] === 'string' && rawDiag['corrId'] !== '' ? rawDiag['corrId'] : undefined;
  const requestId = typeof box['requestId'] === 'string' && box['requestId'] !== '' ? box['requestId'] : undefined;
  const text = typeof box['text'] === 'string' && box['text'] !== '' ? box['text'] : undefined;
  return {
    ok: false,
    error: {
      ...error,
      ...(detail === undefined ? {} : { detail }),
      ...(hint === undefined ? {} : { hint }),
      ...(helpUrl === undefined ? {} : { helpUrl }),
      ...(project === undefined ? {} : { project }),
      ...(failure === undefined ? {} : { failure }),
      ...(pendingBuilds === undefined ? {} : { pendingBuilds }),
    },
    ...(corrId === undefined ? {} : { diag: { corrId } }),
    ...(box['journaled'] === true ? { journaled: true } : {}),
    ...(requestId === undefined ? {} : { requestId }),
    ...(text === undefined ? {} : { text }),
  };
}

function pendingBuildsOf(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const names = value.filter((name): name is string => typeof name === 'string' && name !== '');
  return names.length === 0 ? undefined : names;
}

function installFailureOf(value: unknown): InstallFailure | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const record = value as Record<string, unknown>;
  if (typeof record.kind !== 'string' || typeof record.command !== 'string') return undefined;
  return value as InstallFailure;
}

/**
 * GET 的查询参数：值为 undefined 的键直接丢掉，不进 URL。
 */
export type Query = Record<string, string | number | boolean | undefined>;

/**
 * GET 的可选项；目前只有中止信号。
 */
export interface ApiGetOptions {
  /** 中止这次读。 */
  readonly signal?: AbortSignal | undefined;
}

/**
 * 打一条宿主读口。
 * @param route 路由，相对 API_PREFIX，不带前导斜杠。
 * @param query 查询参数，undefined 的值不序列化。
 * @param options 中止信号等。
 * @returns HTTP 不是 2xx 时给 ok: false（code 为 http）；响应体不是 JSON 会当场抛，调用点要接住。
 */
export async function apiGet<T>(
  route: string,
  query: Query = {},
  options: ApiGetOptions = {},
): Promise<ApiResponse<T>> {
  const { signal } = options;
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) search.set(key, String(value));
  }
  const suffix = search.toString();
  const target = suffix === '' ? `${API_PREFIX}/${route}` : `${API_PREFIX}/${route}?${suffix}`;

  const response = await fetch(target, {
    method: 'GET',
    headers: { accept: 'application/json' },
    ...(signal === undefined ? {} : { signal }),
  });

  if (!response.ok) {
    return {
      ok: false,
      error: { code: 'http', message: `宿主返回 HTTP ${response.status}` },
    };
  }

  return (await response.json()) as ApiResponse<T>;
}

/**
 * 打一条宿主写口。
 * @param route 路由，相对 API_PREFIX，不带前导斜杠。
 * @param body 请求体，按 JSON 序列化。
 * @returns HTTP 不是 2xx 时给 ok: false（code 为 http）；响应体不是 JSON 会当场抛。
 */
export async function apiPost<T>(route: string, body: Record<string, unknown>): Promise<ApiResponse<T>> {
  const response = await fetch(`${API_PREFIX}/${route}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const text = await response.text();
    const body = text.startsWith('{') ? (JSON.parse(text) as { readonly error?: ApiError }) : null;
    const error = body?.error;
    if (error !== undefined && typeof error.code === 'string' && typeof error.message === 'string') {
      return { ok: false, error };
    }
    return { ok: false, error: { code: 'http', message: `宿主返回 HTTP ${response.status}` } };
  }

  return (await response.json()) as ApiResponse<T>;
}
