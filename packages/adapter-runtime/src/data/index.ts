import {
  BROWSER_READ_SESSIONS,
  BROWSER_SESSION_IDLE_MS,
  allSame,
  noWrite,
  pageErrorOf,
  planResultsOf,
  readPageAnswer,
  scriptArgProblemOf,
  type Seam,
} from '@dsh-workbench/shared/host-internal';
import type {
  CallOverrides,
  DataCallOptions,
  DataFailure,
  DataReader,
  DataRequest,
  DataResult,
  PlanStepResult,
  RecipeCalls,
  RecipeResults,
  RequestPlan,
  PlanResults,
  RequestRecipe,
  SubmitPlanOptions,
  PageAnswer,
} from '@dsh-workbench/shared/host-internal';
import { opencliResultOf } from '../cli/opencli-wire.js';
import { browserRead, type BrowserReadResult } from '../browser/index.js';
import { attachOf } from './attachment.js';
import { readHttp } from './http.js';
import { createCommandRead } from './command-read.js';
import { createSessionLease } from './session-lease.js';
import { submitPlanOf, type SubmitRun } from './submit-plan.js';
import { prepareDataOf } from './data-prepare.js';
import { readSessionOf, sessionOf, writeSessionOf, type DataReaderOptions } from './types.js';
import {
  allFailure,
  asRecord,
  browserFailure,
  failure,
  pickOf,
} from './result.js';
import {
  channelCallOf,
  channelCommandLine,
  ensureChannel,
  type ChannelCall,
  type ChannelState,
} from './channel.js';

function pageFailureOf(answer: PageAnswer, loginUrl: string | undefined): DataResult<unknown> {
  const pageCode = answer.ok ? '' : answer.pageCode;
  return {
    ok: false,
    error: pageErrorOf(answer, {
      ...(loginUrl === undefined ? {} : { loginUrl }),
      defaultMessage: `读不到（${pageCode === '' ? 'unknown' : pageCode}）`,
    }),
  };
}

export * from './channel-plugin.js';
export * from './legacy-upgrade.js';
export * from './user-adapters.js';
export type { QueueWaitEvent } from './session-lease.js';
export type { DataReaderOptions, SaveBytes, SaveBytesInput } from './types.js';

export function createDataReader(options: DataReaderOptions = {}): DataReader {
  const fetchOf = options.fetch ?? globalThis.fetch;
  const command = options.command ?? 'opencli';
  const lease = createSessionLease({
    seam: options.seam,
    command,
    max: options.readSessions ?? BROWSER_READ_SESSIONS,
    idleMs: options.sessionIdleMs ?? BROWSER_SESSION_IDLE_MS,
    queueWaitMs: options.queueWaitMs ?? 30_000,
    ...(options.sessionRegistryDir === undefined
      ? {}
      : { registryDir: options.sessionRegistryDir }),
    ...(options.dialectOf === undefined ? {} : { dialectOf: options.dialectOf }),
    ...(options.onQueue === undefined ? {} : { onQueue: options.onQueue }),
  });

  const readCommand = createCommandRead({ seam: options.seam, command });

  type BrowserReadInput = Parameters<typeof browserRead>[0];

  function browserCall(input: {
    readonly seam: Seam;
    readonly script: string;
    readonly url?: string | undefined;
    readonly loginUrl?: string | undefined;
    readonly session: string;
    readonly open?: boolean | undefined;
    readonly timeoutMs?: number | undefined;
    readonly signal?: AbortSignal | undefined;
    readonly retry?: boolean | undefined;
  }): BrowserReadInput {
    return {
      seam: input.seam,
      script: input.script,
      command,
      ...(options.dialectOf === undefined ? {} : { dialect: options.dialectOf() }),
      ...(input.url === undefined ? {} : { url: input.url }),
      ...(input.loginUrl === undefined || input.loginUrl === '' ? {} : { loginUrl: input.loginUrl }),
      session: input.session,
      ...(input.open === undefined ? {} : { open: input.open }),
      ...(input.timeoutMs === undefined ? {} : { timeoutMs: input.timeoutMs }),
      ...(input.signal === undefined ? {} : { signal: input.signal }),
      ...(input.retry === undefined ? {} : { retry: input.retry }),
    };
  }

  type Guarded<T> =
    | { readonly kind: 'done'; readonly value: T }
    | { readonly kind: 'failed'; readonly result: DataFailure };

  type UnwrappedBrowser = { readonly ok: true; readonly result: BrowserReadResult } | DataFailure;

  function unwrapBrowser(got: Guarded<BrowserReadResult>, loginUrl?: string): UnwrappedBrowser {
    if (got.kind === 'failed') return got.result;
    if (!got.value.ok) return browserFailure(got.value, loginUrl);
    return { ok: true, result: got.value };
  }

  function recipeBrowserInput(
    recipe: RequestRecipe,
    script: string,
    seam: Seam,
    callOptions: DataCallOptions,
  ): Parameters<typeof guardedBrowser>[0] {
    return {
      seam,
      script,
      url: recipe.origin,
      ...(recipe.loginUrl === undefined ? {} : { loginUrl: recipe.loginUrl }),
      ...(recipe.session === undefined ? {} : { session: recipe.session }),
      ...(callOptions.open === undefined ? {} : { open: callOptions.open }),
      ...(recipe.timeoutMs === undefined ? {} : { timeoutMs: recipe.timeoutMs }),
      ...(callOptions.signal === undefined ? {} : { signal: callOptions.signal }),
    };
  }

  async function guardedBrowser(input: {
    readonly seam: Seam;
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
  }): Promise<Guarded<BrowserReadResult>> {
    const argv = scriptArgProblemOf(input.script);
    if (argv !== undefined) return { kind: 'failed', result: failure('invalid-request', argv) };
    const write = input.purpose === 'write';
    const session =
      input.finalSession ??
      (write ? writeSessionOf(input.session, input.url) : readSessionOf(input.session, input.url));
    return serialGuard(
      session,
      input.signal,
      () => browserRead(browserCall({ ...input, session })),
      write,
    );
  }

  async function serialGuard<T>(
    session: string,
    signal: AbortSignal | undefined,
    work: () => Promise<T>,
    write = false,
  ): Promise<Guarded<T>> {
    return lease.guard(session, { write, signal }, work);
  }

  async function readBrowser(
    request: Extract<DataRequest, { kind: 'browser' }>,
    callOptions: DataCallOptions,
  ): Promise<DataResult<unknown>> {
    if (options.seam === undefined) return failure('invalid-request', '没有执行缝，读不了浏览器');
    const open = callOptions.open ?? request.open;
    const got = await guardedBrowser({
      seam: options.seam as Seam,
      script: request.script,
      ...(request.url === undefined ? {} : { url: request.url }),
      ...(request.loginUrl === undefined ? {} : { loginUrl: request.loginUrl }),
      ...(request.session === undefined ? {} : { session: request.session }),
      ...(open === undefined ? {} : { open }),
      ...(request.timeoutMs === undefined ? {} : { timeoutMs: request.timeoutMs }),
      ...(callOptions.signal === undefined ? {} : { signal: callOptions.signal }),
    });
    const unwrapped = unwrapBrowser(got, request.loginUrl);
    if (!unwrapped.ok) return unwrapped;
    return { ok: true, data: unwrapped.result.value };
  }

  const channelState: { value: ChannelState } = { value: 'unknown' };

  async function readChannel(
    seam: Seam,
    call: ChannelCall,
    recipe: RequestRecipe,
    signal: AbortSignal | undefined,
  ): Promise<DataResult<unknown> | undefined> {
    const result = await seam
      .run({
        command: channelCommandLine(call),
        intent: noWrite(),
        retry: recipe.request.method === 'GET' ? 'safe' : 'never',
        timeoutMs: call.timeoutMs + 5000,
        bestEffort: true,
        ...(signal === undefined ? {} : { signal }),
      })
      .catch(() => undefined);
    if (result === undefined) return undefined;
    if (result.aborted) return failure('aborted', '已停止', { pageCode: 'aborted' });
    if (result.timedOut) return failure('timeout', `通道读超时（${call.timeoutMs}ms）`);
    if (result.exitCode !== 0) return undefined;
    const parsed = opencliResultOf(result.stdout);
    if (parsed === undefined) return undefined;
    const box = asRecord(parsed);
    if (box === undefined) return undefined;
    if (box['ok'] !== true) {
      return pageFailureOf(readPageAnswer(box, { defaultPageCode: '', includeHint: false }), recipe.loginUrl);
    }
    if (recipe.response?.kind === 'text') {
      return typeof box['text'] === 'string'
        ? { ok: true, data: box['text'] }
        : failure('parse', '通道没有回 text', { detail: JSON.stringify(parsed).slice(0, 2000) });
    }
    const path = recipe.response?.path;
    if (path === undefined) return { ok: true, data: box['data'] };
    const value = pickOf(box['data'], path);
    return value === undefined
      ? failure('parse', `返回里没有 ${path} 这一格`, { detail: JSON.stringify(parsed).slice(0, 2000) })
      : { ok: true, data: value };
  }

  async function readRecipe(
    recipe: RequestRecipe,
    overrides: CallOverrides | undefined,
    mode: 'request' | 'submit',
    callOptions: DataCallOptions,
  ): Promise<DataResult<unknown>> {
    const prepared = prepareDataOf({ mode, recipe, overrides, seam: options.seam });
    if (!prepared.ok) return prepared.result;
    const seam = prepared.seam;
    const call =
      options.channel === false || recipe.authLoss !== undefined
        ? undefined
        : channelCallOf(recipe, overrides ?? {}, command);
    if (call !== undefined && (await ensureChannel(seam, command, channelState, options.channelInstalled))) {
      const viaChannel = await readChannel(seam, call, recipe, callOptions.signal);
      if (viaChannel !== undefined) return viaChannel;
      channelState.value = 'unavailable';
    }
    const scripted = prepared.scriptOf();
    if (!scripted.ok) return scripted;
    const got = await guardedBrowser({
      ...recipeBrowserInput(recipe, scripted.data, seam, callOptions),
      ...(mode === 'submit' ? { purpose: 'write' as const } : {}),
    });
    const unwrapped = unwrapBrowser(got, recipe.loginUrl);
    if (!unwrapped.ok) return unwrapped;
    const result = unwrapped.result;
    const answer = readPageAnswer(result.value, { successKeys: ['data', 'text'] });
    if (answer.ok) return { ok: true, data: answer.data };
    return failure('parse', '页面脚本没有回 data / text', {
      detail: JSON.stringify(result.value).slice(0, 2000),
    });
  }

  async function readMany(
    recipe: RequestRecipe,
    calls: RecipeCalls,
    callOptions: DataCallOptions,
  ): Promise<RecipeResults> {
    const names = calls !== null && typeof calls === 'object' ? Object.keys(calls) : [];
    const prepared = prepareDataOf({ mode: 'requestMany', recipe, calls, seam: options.seam });
    if (!prepared.ok) return prepared.result;
    const seam = prepared.seam;
    const got = await guardedBrowser(recipeBrowserInput(recipe, prepared.script, seam, callOptions));
    if (got.kind === 'failed') return allFailure(names, got.result.error.code, got.result.error.message, got.result.error);
    const result = got.value;
    if (!result.ok) {
      const one = browserFailure(result, recipe.loginUrl);
      const failed: Record<string, DataResult<unknown>> = {};
      for (const name of names) failed[name] = one;
      return failed;
    }
    const box = asRecord(result.value);
    const results = box === undefined ? undefined : asRecord(box['results']);
    if (box === undefined || box['ok'] !== true || results === undefined) {
      return allFailure(names, 'parse', '页面脚本没有回 results', {
        detail: JSON.stringify(result.value).slice(0, 2000),
      });
    }
    const out: Record<string, DataResult<unknown>> = {};
    for (const name of names) {
      const entry = asRecord(results[name]);
      if (entry === undefined) {
        out[name] = failure('parse', `页面脚本没有回 ${name} 这条`);
        continue;
      }
      const answer = readPageAnswer(entry, { successKeys: ['data', 'text'], includeHint: false });
      if (answer.ok) {
        out[name] = { ok: true, data: answer.data };
        continue;
      }
      if (entry['ok'] === true) {
        out[name] = failure('parse', `页面脚本 ${name} 这条没有 data / text`);
        continue;
      }
      out[name] = pageFailureOf(answer, recipe.loginUrl);
    }
    return out;
  }

  const recipeMethodOf =
    (mode: 'request' | 'submit') =>
    async <T = unknown>(
      recipe: RequestRecipe,
      overrides?: CallOverrides,
      callOptions: DataCallOptions = {},
    ): Promise<DataResult<T>> =>
      (await readRecipe(recipe, overrides, mode, callOptions)) as DataResult<T>;

  return {
    async read<T = unknown>(request: DataRequest, callOptions: DataCallOptions = {}): Promise<DataResult<T>> {
      if (request.kind === 'http') return (await readHttp(request, callOptions, fetchOf)) as DataResult<T>;
      if (request.kind === 'browser') return (await readBrowser(request, callOptions)) as DataResult<T>;
      if (request.kind === 'command') return (await readCommand(request, callOptions)) as DataResult<T>;
      return failure('invalid-request', '不认识的读类型') as DataResult<T>;
    },
    request: recipeMethodOf('request'),
    async requestMany<T = unknown>(
      recipe: RequestRecipe,
      calls: RecipeCalls,
      callOptions: DataCallOptions = {},
    ): Promise<RecipeResults<T>> {
      return (await readMany(recipe, calls, callOptions)) as RecipeResults<T>;
    },
    async plan(plan: RequestPlan, callOptions: DataCallOptions = {}): Promise<PlanResults> {
      const prepared = prepareDataOf({ mode: 'plan', plan, seam: options.seam });
      if (!prepared.ok) return prepared.result;
      const seam = prepared.seam;
      const session = sessionOf(plan.session);
      const names = plan.steps.map((one) => one.name);
      const got = await guardedBrowser({
        seam,
        script: prepared.script,
        url: plan.origin,
        ...(plan.loginUrl === undefined ? {} : { loginUrl: plan.loginUrl }),
        session,
        open: callOptions.open ?? false,
        ...(plan.timeoutMs === undefined ? {} : { timeoutMs: plan.timeoutMs }),
        ...(callOptions.signal === undefined ? {} : { signal: callOptions.signal }),
      });
      if (got.kind === 'failed') return allSame(plan, got.result.error);
      const result = got.value;
      if (!result.ok) return allSame(plan, browserFailure(result, plan.loginUrl).error);
      const outcome = planResultsOf(result.value, names, {
        ...(plan.loginUrl === undefined ? {} : { loginUrl: plan.loginUrl }),
      });
      const final: Record<string, PlanStepResult<unknown>> = { ...outcome };
      for (const step of plan.steps) {
        if (step.response?.saveAs !== 'attachment') continue;
        const one = outcome[step.name];
        if (one !== undefined) final[step.name] = await attachOf(step, one, options.saveBytes);
      }
      return final;
    },
    async submitPlan(plan: RequestPlan, submitOptions: SubmitPlanOptions): Promise<PlanResults> {
      const prepared = prepareDataOf({
        mode: 'submitPlan',
        plan,
        idempotencyKey: submitOptions.idempotencyKey,
        seam: options.seam,
      });
      if (!prepared.ok) return prepared.result;
      const seam = prepared.seam;
      const session = writeSessionOf(plan.session, plan.origin);
      const run: SubmitRun = async (script) => {
        const got = await guardedBrowser({
          seam,
          script,
          url: plan.origin,
          ...(plan.loginUrl === undefined ? {} : { loginUrl: plan.loginUrl }),
          open: submitOptions.open ?? false,
          ...(plan.timeoutMs === undefined ? {} : { timeoutMs: plan.timeoutMs }),
          ...(submitOptions.signal === undefined ? {} : { signal: submitOptions.signal }),
          retry: false,
          purpose: 'write',
          finalSession: session,
        });
        if (got.kind === 'failed') return got.result;
        if (!got.value.ok) return browserFailure(got.value, plan.loginUrl);
        return { ok: true, value: got.value.value };
      };
      return lease.hold(session, () =>
        submitPlanOf(plan, submitOptions, run, prepared.scriptOf, options.saveBytes),
      );
    },
    submit: recipeMethodOf('submit'),
    dispose() {
      void lease.dispose();
    },
  };
}
