import type { AuthLoss, RecipeAuth, RequestPlan } from '../../contract/readers/data.js';
import { PAGE_LIMITS, PAGE_REF } from './page-probe-protocol.js';

export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
export const CONTENT_TYPES = ['json', 'form'];
export const CREDENTIAL_HEADERS = [
  'authorization',
  'cookie',
  'x-api-key',
  'x-auth-token',
  'x-csrf-token',
  'x-xsrf-token',
];
export const IDENT = /^[A-Za-z][A-Za-z0-9_]*$/;
export const REF = PAGE_REF;

export const DEFAULT_MAX_BYTES = 2_000_000;
export const MAX_MAX_BYTES = 8_000_000;
export const MAX_CALLS = 8;
export const MAX_STEPS = PAGE_LIMITS.maxSteps;
export const DEFAULT_LOOP = 20;
export const MAX_LOOP = 50;
export {
  DATA_DEFAULT_TIMEOUT_MS as DEFAULT_TIMEOUT_MS,
  DATA_TIMEOUT_MAX_MS as MAX_TIMEOUT_MS,
  DATA_TIMEOUT_MIN_MS as MIN_TIMEOUT_MS,
} from '../../contract/data-limits.js';

export interface PageProblem {
  readonly path: string;
  readonly problem: string;
}

export interface PageResponseSpec {
  readonly kind?: string | undefined;
  readonly path?: string | undefined;
  readonly maxBytes?: number | undefined;
  readonly selector?: string | undefined;
  readonly fields?: Readonly<Record<string, string>> | undefined;
  readonly saveAs?: string | undefined;
}

export interface PageProbeRequest {
  readonly origin?: string | undefined;
  readonly method: string;
  readonly url?: string | undefined;
  readonly path?: string | undefined;
  readonly query?: Readonly<Record<string, string | number | boolean>> | undefined;
  readonly headers?: Readonly<Record<string, string>> | undefined;
  readonly body?: unknown;
  readonly contentType?: 'json' | 'form' | undefined;
  readonly response?: PageResponseSpec | undefined;
  readonly auth?: RecipeAuth | undefined;
  readonly authLoss?: AuthLoss | undefined;
}

export interface ManyPageRequest {
  readonly name: string;
  readonly origin?: string | undefined;
  readonly method?: string | undefined;
  readonly url?: string | undefined;
  readonly path?: string | undefined;
  readonly query?: Readonly<Record<string, string | number | boolean>> | undefined;
  readonly headers?: Readonly<Record<string, string>> | undefined;
  readonly response?: PageResponseSpec | undefined;
  readonly auth?: RecipeAuth | undefined;
  readonly authLoss?: AuthLoss | undefined;
  readonly contentType?: 'json' | 'form' | undefined;
}

export interface ManyPageShared {
  readonly origin?: string | undefined;
  readonly auth?: RecipeAuth | undefined;
  readonly authLoss?: AuthLoss | undefined;
  readonly headers?: Readonly<Record<string, string>> | undefined;
}

export interface PageProbeContext {
  readonly mode?: 'recipe' | 'plan' | 'plan-step' | 'call';
  readonly origin?: string | undefined;
  readonly method?: string | undefined;
  readonly contentType?: string | undefined;
  readonly names?: ReadonlySet<string>;
}

export const PLAN_ORIGIN_UNRESOLVED = '这份计划只写了 site，没经过宿主解析';

export function planOriginMissingOf(plan: RequestPlan): boolean {
  return typeof plan.origin !== 'string' || plan.origin.trim() === '';
}

export function assertPlanOriginOf(plan: RequestPlan): string {
  const originText = typeof plan.origin === 'string' ? plan.origin.trim() : '';
  if (originText === '') {
    throw new Error('这份计划还没解析站点：缺少 origin（只写 site 的计划要先经宿主解析）');
  }
  return originText;
}
