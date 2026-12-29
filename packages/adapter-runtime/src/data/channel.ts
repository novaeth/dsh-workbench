import { fileURLToPath } from 'node:url';
import {
  CHANNEL_API_VERSION,
  PlanStepError,
  productWrite,
  quoteShellArg,
  recipeAuthOf,
  recipeBodyTextOf,
  recipeWireOf,
  runPlan,
  type Seam,
} from '@dsh-workbench/shared/host-internal';
import {
  channelInstalledVersion,
  channelPluginPlan,
  channelSiteInstalled,
  channelVersionOf,
} from './channel-plugin.js';
import type { CallOverrides, RecipeAuth, RequestRecipe } from '@dsh-workbench/shared/host-internal';

export const CHANNEL_DIR = fileURLToPath(new URL('../../channel/', import.meta.url));

export type ChannelState = 'unknown' | 'ready' | 'unavailable';

export interface ChannelCall {
  readonly argv: readonly string[];
  readonly timeoutMs: number;
}

function eligibleOf(auth: RecipeAuth): { readonly kind: 'cookie' } | { readonly kind: 'cookieValue'; readonly name: string } | undefined {
  if (auth.kind === 'none') return undefined;
  if (auth.source.kind === 'cookie') return auth.place.in === 'cookie' ? { kind: 'cookie' } : undefined;
  if (auth.source.kind === 'cookieValue') return { kind: 'cookieValue', name: auth.source.name };
  return undefined;
}

export function channelUrlOf(recipe: RequestRecipe, overrides: CallOverrides): string {
  return recipeWireOf(recipe, overrides).url;
}

export function wireBodyOf(
  recipe: RequestRecipe,
  overrides: CallOverrides,
): { readonly contentType: 'json' | 'form'; readonly body: string | undefined } {
  const wire = recipeWireOf(recipe, overrides);
  return { contentType: wire.contentType, body: recipeBodyTextOf(wire) };
}

function placeArgsOf(recipe: RequestRecipe): readonly string[] {
  const auth = recipeAuthOf(recipe);
  if (auth.kind === 'none' || auth.place.in === 'cookie') return [];
  if (auth.place.in === 'header') {
    const prefix = auth.place.prefix;
    return [
      '--place',
      `header:${auth.place.name}`,
      ...(prefix === undefined ? [] : ['--prefix', prefix]),
    ];
  }
  if (auth.place.in === 'query') return ['--place', `query:${auth.place.name}`];
  return ['--place', `body:${auth.place.field}`];
}

export function channelCallOf(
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
  const argv = [
    command,
    'workbench',
    write ? 'send' : 'fetch',
    '--api',
    String(CHANNEL_API_VERSION),
    '--url',
    wire.url,
    '--jar',
    'cookie',
    ...(source.kind === 'cookieValue' ? ['--cookie', source.name] : []),
    ...placeArgsOf(recipe),
    ...(Object.keys(wire.headers).length === 0 ? [] : ['--headers', JSON.stringify(wire.headers)]),
    '--kind',
    wire.response.kind,
    '--maxBytes',
    String(wire.response.maxBytes),
    '-f',
    'json',
    ...(write ? ['--method', wire.method] : []),
    ...(write ? ['--content-type', wire.contentType] : []),
    ...(write && body !== undefined ? ['--body', body] : []),
  ];
  return { argv, timeoutMs: recipe.timeoutMs ?? 25_000 };
}

export function channelAlreadyInstalled(): boolean {
  const shipped = channelVersionOf(CHANNEL_DIR);
  return shipped !== undefined && channelInstalledVersion() === shipped && channelSiteInstalled();
}

export async function ensureChannel(
  seam: Seam,
  command: string,
  state: { value: ChannelState },
  ready: () => boolean = channelAlreadyInstalled,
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

export function channelCommandLine(call: ChannelCall): string {
  return call.argv.map((one) => quoteShellArg(one)).join(' ');
}
