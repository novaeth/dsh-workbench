import type { DshHostContext, DshRequest, DshResponse, DshWebRoute } from '../api/dsh.js';

export interface FakeRouteHostOptions {
  readonly known?: Readonly<Record<string, unknown>>;
  readonly logger?: { warn(message: string): void };
}

export interface FakeRouteHost {
  readonly ctx: DshHostContext;
  readonly routes: DshWebRoute[];
  readonly warnings: string[];
}

export interface FakeResponseState {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

/** 造一个只收集已注册路由与告警的宿主 ctx，给路由注册类单测用。 */
export function createFakeRouteHost(options: FakeRouteHostOptions = {}): FakeRouteHost {
  const routes: DshWebRoute[] = [];
  const warnings: string[] = [];
  const known = options.known ?? {};
  const ctx = {
    get: (name: string) => known[name],
    provide: () => () => {},
    effect: () => () => {},
    inject: () => () => {},
    logger: {
      info: () => {},
      warn: (message: string) => {
        warnings.push(message);
        options.logger?.warn?.(message);
      },
    },
    webServer: {
      register: (route: DshWebRoute) => {
        routes.push(route);
        return () => {};
      },
    },
  } as unknown as DshHostContext;
  return { ctx, routes, warnings };
}

/** 造一个记下状态码、响应头与正文的响应对象。 */
export function createFakeResponse(): { res: DshResponse; state: FakeResponseState } {
  const state: FakeResponseState = { statusCode: 0, headers: {}, body: '' };
  const res = {
    get statusCode() {
      return state.statusCode;
    },
    set statusCode(value: number) {
      state.statusCode = value;
    },
    setHeader: (name: string, value: string) => {
      state.headers[name] = value;
    },
    end: (body?: string) => {
      state.body = body ?? '';
    },
  } as unknown as DshResponse;
  return { res, state };
}

/** 造一个带 JSON 正文的 POST 请求。 */
export function postRequest(url: string, body: unknown = {}): DshRequest {
  const chunks = [Buffer.from(JSON.stringify(body))];
  return {
    method: 'POST',
    url,
    [Symbol.asyncIterator]: () => {
      let index = 0;
      return {
        next: async () =>
          index < chunks.length
            ? { value: chunks[index++], done: false }
            : { value: undefined, done: true },
      };
    },
  } as unknown as DshRequest;
}

/** 造一个无正文的 GET 请求。 */
export function getRequest(url: string): DshRequest {
  return { method: 'GET', url } as unknown as DshRequest;
}
