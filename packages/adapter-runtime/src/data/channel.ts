import { fileURLToPath } from 'node:url';
import { type CallOverrides, type DataResult, type RecipeAuth, type RequestRecipe } from '@dsh-workbench/shared/host-internal/data';
import {
  CHANNEL_API_VERSION,
  CHANNEL_ARGV,
  CHANNEL_DEFAULT_TIMEOUT_MS,
  PlanStepError,
  readPageAnswer,
  recipeAuthOf,
  recipeBodyTextOf,
  recipeWireOf,
  runPlan,
} from '@dsh-workbench/shared/host-internal/data';
import { quoteShellArg } from '@dsh-workbench/shared/host-internal/platform';
import { noWrite, productWrite, type Seam } from '@dsh-workbench/shared/host-internal/seam';
import { opencliResultOf } from '../cli/opencli-wire.js';
import {
  channelInstalledVersion,
  channelPluginPlan,
  channelSiteInstalled,
  channelVersionOf,
} from './channel-plugin.js';
import { answerFailureOf, asRecord, failure, pickOf } from './result.js';

const CHANNEL_DIR = fileURLToPath(new URL('../../channel/', import.meta.url));

type ChannelState = 'unknown' | 'ready' | 'unavailable';

interface ChannelCall {
  readonly argv: readonly string[];
  readonly timeoutMs: number;
}

type ChannelRun = (
  request: Parameters<Seam['run']>[0],
) => Promise<Awaited<ReturnType<Seam['run']>> | undefined>;

export interface ChannelReadOptions {
  readonly enabled?: boolean | undefined;
  readonly installed?: (() => boolean) | undefined;
}

export interface ChannelReadInput {
  readonly seam: Seam;
  readonly run?: ChannelRun | undefined;
  readonly command: string;
  readonly recipe: RequestRecipe;
  readonly overrides?: CallOverrides | undefined;
  readonly signal?: AbortSignal | undefined;
}

export interface ChannelReader {
  read(input: ChannelReadInput): Promise<DataResult<unknown> | undefined>;
}

function eligibleOf(auth: RecipeAuth): { readonly kind: 'cookie' } | { readonly kind: 'cookieValue'; readonly name: string } | undefined {
  if (auth.kind === 'none') return undefined;
  if (auth.source.kind === 'cookie') return auth.place.in === 'cookie' ? { kind: 'cookie' } : undefined;
  if (auth.source.kind === 'cookieValue') return { kind: 'cookieValue', name: auth.source.name };
  return undefined;
}

function placeArgsOf(recipe: RequestRecipe): readonly string[] {
  const auth = recipeAuthOf(recipe);
  if (auth.kind === 'none' || auth.place.in === 'cookie') return [];
  if (auth.place.in === 'header') {
    const prefix = auth.place.prefix;
    return [
      CHANNEL_ARGV.place,
      `header:${auth.place.name}`,
      ...(prefix === undefined ? [] : [CHANNEL_ARGV.prefix, prefix]),
    ];
  }
  if (auth.place.in === 'query') return [CHANNEL_ARGV.place, `query:${auth.place.name}`];
  return [CHANNEL_ARGV.place, `body:${auth.place.field}`];
}

function channelCallOf(
  recipe: RequestRecipe,
  overrides: CallOverrides,
  command: string,
): ChannelCall | undefined {
  const auth = recipeAuthOf(recipe);
  const source = eligibleOf(auth);
  if (source === undefined) return undefined;
  const wire = recipeWireOf(recipe, overrides);
  const write = wire.method !== 'GET';
  const body = write ? recipeBodyTextOf(wire) : undefined;
  const timeoutMs = recipe.timeoutMs ?? CHANNEL_DEFAULT_TIMEOUT_MS;
  const argv = [
    command,
    'workbench',
    write ? 'send' : 'fetch',
    CHANNEL_ARGV.api,
    String(CHANNEL_API_VERSION),
    CHANNEL_ARGV.url,
    wire.url,
    CHANNEL_ARGV.jar,
    'cookie',
    ...(source.kind === 'cookieValue' ? [CHANNEL_ARGV.cookie, source.name] : []),
    ...placeArgsOf(recipe),
    ...(Object.keys(wire.headers).length === 0 ? [] : [CHANNEL_ARGV.headers, JSON.stringify(wire.headers)]),
    CHANNEL_ARGV.kind,
    wire.response.kind,
    CHANNEL_ARGV.maxBytes,
    String(wire.response.maxBytes),
    CHANNEL_ARGV.timeout,
    String(timeoutMs),
    '-f',
    'json',
    ...(write ? ['--method', wire.method] : []),
    ...(write ? ['--content-type', wire.contentType] : []),
    ...(write && body !== undefined ? ['--body', body] : []),
  ];
  return { argv, timeoutMs };
}

function channelAlreadyInstalled(): boolean {
  const shipped = channelVersionOf(CHANNEL_DIR);
  return shipped !== undefined && channelInstalledVersion() === shipped && channelSiteInstalled();
}

async function ensureChannel(
  seam: Seam,
  state: { value: ChannelState },
  ready: () => boolean,
): Promise<boolean> {
  if (state.value === 'ready') return true;
  if (state.value === 'unavailable') return false;
  if (ready()) {
    state.value = 'ready';
    return true;
  }
  const plan = channelPluginPlan({ channelDir: CHANNEL_DIR });
  if (plan === undefined) {
    state.value = 'unavailable';
    return false;
  }
  try {
    await runPlan(plan.steps, { seam, intent: productWrite(), timeoutMs: 120_000 });
  } catch (error) {
    if (!(error instanceof PlanStepError)) throw error;
    state.value = 'unavailable';
    return false;
  }
  state.value = 'ready';
  return true;
}

function channelCommandLine(call: ChannelCall): string {
  return call.argv.map((one) => quoteShellArg(one)).join(' ');
}

async function readChannel(
  run: ChannelRun,
  call: ChannelCall,
  recipe: RequestRecipe,
  signal: AbortSignal | undefined,
): Promise<DataResult<unknown> | undefined> {
  const result = await run({
    command: channelCommandLine(call),
    intent: noWrite(),
    retry: recipe.request.method === 'GET' ? 'safe' : 'never',
    timeoutMs: call.timeoutMs + 5000,
    bestEffort: true,
    ...(signal === undefined ? {} : { signal }),
  });
  if (result === undefined) return undefined;
  if (result.aborted) return failure('aborted', '已停止', { pageCode: 'aborted' });
  if (result.timedOut) return failure('timeout', `通道读超时（${call.timeoutMs}ms）`);
  if (result.exitCode !== 0) return undefined;
  const parsed = opencliResultOf(result.stdout);
  if (parsed === undefined) return undefined;
  const box = asRecord(parsed);
  if (box === undefined) return undefined;
  if (box['ok'] !== true) {
    return answerFailureOf(
      readPageAnswer(box, { defaultPageCode: '', includeHint: false }),
      recipe.loginUrl,
    );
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

export function createChannelReader(options: ChannelReadOptions = {}): ChannelReader {
  const state: { value: ChannelState } = { value: 'unknown' };
  const ready = options.installed ?? channelAlreadyInstalled;
  return {
    async read(input) {
      if (options.enabled === false || input.recipe.authLoss !== undefined) return undefined;
      const call = channelCallOf(input.recipe, input.overrides ?? {}, input.command);
      if (call === undefined) return undefined;
      if (!(await ensureChannel(input.seam, state, ready))) return undefined;
      const run: ChannelRun = input.run ?? ((request) => input.seam.run(request));
      const viaChannel = await readChannel(run, call, input.recipe, input.signal);
      if (viaChannel !== undefined) return viaChannel;
      state.value = 'unavailable';
      return undefined;
    },
  };
}
