import { BROWSER_READ_SESSIONS, BROWSER_SESSION_IDLE_MS } from '@dsh-workbench/shared/host-internal/runtime';
import { allSame, planResultsOf, readPageAnswer } from '@dsh-workbench/shared/host-internal/data';
import { type Seam } from '@dsh-workbench/shared/host-internal/seam';
import type { CallOverrides, DataCallOptions, DataRequest, DataResult, PlanStepResult, RecipeCalls, RecipeResults, RequestPlan, PlanResults, RequestRecipe, SubmitPlanOptions } from '@dsh-workbench/shared/host-internal/data';
import { attachOf } from './attachment.js';
import { readHttp } from './http.js';
import { createCommandRead } from './command-read.js';
import { createSessionLease } from './session-lease.js';
import { submitPlanOf, type SubmitRun } from './submit-plan.js';
import { prepareDataOf } from './data-prepare.js';
import { sessionOf, writeSessionOf, type DataReaderOptions, type RuntimeDataReader } from './types.js';
import { allFailure, answerFailureOf, asRecord, failure, seamMissingOf } from './result.js';
import { createChannelReader } from './channel.js';
import { createScriptedPage, recipePageInput } from './scriptedPage.js';
import { isRecord } from '@dsh-workbench/shared/host-internal/guards';

export * from './channel-plugin.js';
export * from './legacy-upgrade.js';
export * from './user-adapters.js';
export type { QueueWaitEvent } from './session-lease.js';
export type { DataReaderOptions, RuntimeDataReader, SaveBytes, SaveBytesInput } from './types.js';

export function createDataReader(options: DataReaderOptions = {}): RuntimeDataReader {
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
  const channel = createChannelReader({
    enabled: options.channel !== false,
    ...(options.channelInstalled === undefined ? {} : { installed: options.channelInstalled }),
  });

  const scriptedPage = createScriptedPage({
    command,
    ...(options.dialectOf === undefined ? {} : { dialectOf: options.dialectOf }),
    guard: (session, guardOptions, work) => lease.guard(session, guardOptions, work),
  });

  async function readBrowser(
    request: Extract<DataRequest, { kind: 'browser' }>,
    callOptions: DataCallOptions,
  ): Promise<DataResult<unknown>> {
    if (options.seam === undefined) return failure('invalid-request', seamMissingOf('browser-read'));
    const open = callOptions.open ?? request.open;
    const page = await scriptedPage.run(options.seam as Seam, {
      script: request.script,
      url: request.url,
      loginUrl: request.loginUrl,
      session: request.session,
      open,
      timeoutMs: request.timeoutMs,
      signal: callOptions.signal,
    });
    return page.ok ? { ok: true, data: page.value } : page;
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
    const viaChannel = await channel.read({
      seam,
      run: (request) => seam.run(request).catch(() => undefined),
      command,
      recipe,
      overrides: overrides ?? {},
      ...(callOptions.signal === undefined ? {} : { signal: callOptions.signal }),
    });
    if (viaChannel !== undefined) return viaChannel;
    const scripted = prepared.scriptOf();
    if (!scripted.ok) return scripted;
    const page = await scriptedPage.run(seam, recipePageInput(recipe, scripted.data, callOptions, mode));
    if (!page.ok) return page;
    const answer = readPageAnswer(page.value, { successKeys: ['data', 'text'] });
    if (answer.ok) return { ok: true, data: answer.data };
    return failure('parse', '页面脚本没有回 data / text', {
      detail: JSON.stringify(page.value).slice(0, 2000),
    });
  }

  async function readMany(
    recipe: RequestRecipe,
    calls: RecipeCalls,
    callOptions: DataCallOptions,
  ): Promise<RecipeResults> {
    const names = isRecord(calls) ? Object.keys(calls) : [];
    const prepared = prepareDataOf({ mode: 'requestMany', recipe, calls, seam: options.seam });
    if (!prepared.ok) return prepared.result;
    const seam = prepared.seam;
    const page = await scriptedPage.run(seam, recipePageInput(recipe, prepared.script, callOptions));
    if (!page.ok) return allFailure(names, page.error.code, page.error.message, page.error);
    const box = asRecord(page.value);
    const results = box === undefined ? undefined : asRecord(box['results']);
    if (box === undefined || box['ok'] !== true || results === undefined) {
      return allFailure(names, 'parse', '页面脚本没有回 results', {
        detail: JSON.stringify(page.value).slice(0, 2000),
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
      out[name] = answerFailureOf(answer, recipe.loginUrl);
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
      const page = await scriptedPage.run(seam, {
        script: prepared.script,
        url: plan.origin,
        loginUrl: plan.loginUrl,
        session,
        open: callOptions.open ?? false,
        timeoutMs: plan.timeoutMs,
        signal: callOptions.signal,
      });
      if (!page.ok) return allSame(plan, page.error);
      const outcome = planResultsOf(page.value, names, {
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
      const run: SubmitRun = (script) =>
        scriptedPage.run(seam, {
          script,
          url: plan.origin,
          loginUrl: plan.loginUrl,
          open: submitOptions.open ?? false,
          timeoutMs: plan.timeoutMs,
          signal: submitOptions.signal,
          retry: false,
          purpose: 'write',
          finalSession: session,
        });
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
