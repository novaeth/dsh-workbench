import type {
  DataCallOptions,
  DataFailure,
  RequestRecipe,
} from '@dsh-workbench/shared/host-internal/base';
import { scriptArgProblemOf } from '@dsh-workbench/shared/host-internal/platform';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import { browserRead } from '../browser/index.js';
import type { SessionDialect } from '../cli/index.js';
import { browserFailure, failure } from './result.js';
import { readSessionOf, writeSessionOf } from './types.js';

export interface ScriptedPageInput {
  readonly script: string;
  readonly url?: string | undefined;
  readonly loginUrl?: string | undefined;
  readonly session?: string | undefined;
  readonly open?: boolean | undefined;
  readonly timeoutMs?: number | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly retry?: boolean | undefined;
  readonly purpose?: 'read' | 'write' | undefined;
  readonly finalSession?: string | undefined;
}

export type ScriptedPageResult = { readonly ok: true; readonly value: unknown } | DataFailure;

type Guarded<T> =
  | { readonly kind: 'done'; readonly value: T }
  | { readonly kind: 'failed'; readonly result: DataFailure };

export interface ScriptedPageDeps {
  readonly command: string;
  readonly dialectOf?: (() => SessionDialect) | undefined;
  readonly guard: <T>(
    session: string,
    options: { readonly write: boolean; readonly signal?: AbortSignal | undefined },
    work: () => Promise<T>,
  ) => Promise<Guarded<T>>;
}

export interface ScriptedPageRunner {
  run(seam: Seam, input: ScriptedPageInput): Promise<ScriptedPageResult>;
}

export function recipePageInput(
  recipe: RequestRecipe,
  script: string,
  callOptions: DataCallOptions,
  mode: 'request' | 'requestMany' | 'submit' = 'request',
): ScriptedPageInput {
  return {
    script,
    url: recipe.origin,
    loginUrl: recipe.loginUrl,
    session: recipe.session,
    open: callOptions.open,
    timeoutMs: recipe.timeoutMs,
    signal: callOptions.signal,
    ...(mode === 'submit' ? { purpose: 'write' } : {}),
  };
}

export function createScriptedPage(deps: ScriptedPageDeps): ScriptedPageRunner {
  return {
    async run(seam, input) {
      const argv = scriptArgProblemOf(input.script);
      if (argv !== undefined) return failure('invalid-request', argv);
      const write = input.purpose === 'write';
      const session =
        input.finalSession ??
        (write ? writeSessionOf(input.session, input.url) : readSessionOf(input.session, input.url));
      const dialect = deps.dialectOf?.();
      const got = await deps.guard(
        session,
        { write, ...(input.signal === undefined ? {} : { signal: input.signal }) },
        () =>
          browserRead({
            seam,
            script: input.script,
            command: deps.command,
            dialect,
            url: input.url,
            loginUrl: input.loginUrl === '' ? undefined : input.loginUrl,
            session,
            open: input.open,
            timeoutMs: input.timeoutMs,
            signal: input.signal,
            retry: input.retry,
          }),
      );
      if (got.kind === 'failed') return got.result;
      if (!got.value.ok) return browserFailure(got.value, input.loginUrl);
      return { ok: true, value: got.value.value };
    },
  };
}
