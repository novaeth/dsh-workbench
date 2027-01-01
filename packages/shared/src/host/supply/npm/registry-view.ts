import { now as clockNow } from '../../runtime/time.js';
import { productWrite } from '../../seam/intent.js';
import type { Seam } from '../../seam/run.js';
import { quoteShellArg } from '../../platform/ops/shell-text.js';
import { pnpmLinePrefixOf, pnpmOverrideOf } from '../../profile/pnpm-command.js';

export interface RegistryViewRequest {
  readonly seam: Seam;
  readonly target: string;
  readonly fields: readonly string[];
  readonly json: boolean;
  readonly registry?: string | undefined;
  readonly cacheDir?: string | undefined;
  readonly timeoutMs: number;
  readonly fallback: 'pnpm' | 'never';
  readonly acceptEmpty?: boolean | undefined;
}

export type RegistryViewResult =
  | { readonly ok: true; readonly stdout: string }
  | { readonly ok: false; readonly reason: 'absent' | 'unknown' };

export interface TimedCache<T> {
  get(key: string): T | undefined;
  set(key: string, value: T, ttlMs: number): void;
}

export interface RegistryView {
  read(request: RegistryViewRequest): Promise<RegistryViewResult>;
  readEach(request: RegistryViewRequest): AsyncIterable<RegistryViewResult>;
  cache<T>(): TimedCache<T>;
  reset(): void;
}

const ABSENT_MARKERS = ['E404', 'ERR_PNPM_FETCH_404', 'ETARGET', 'No match found', 'is not in this registry'] as const;

function absentIn(text: string): boolean {
  return ABSENT_MARKERS.some((marker) => text.includes(marker));
}

function commandsOf(request: RegistryViewRequest): readonly string[] {
  const target = quoteShellArg(request.target);
  const fields = request.fields.length === 0 ? '' : ` ${request.fields.join(' ')}`;
  const json = request.json ? ' --json' : '';
  const registry = request.registry === undefined ? '' : ` --registry ${quoteShellArg(request.registry)}`;
  const cache = request.cacheDir === undefined ? '' : ` --cache ${quoteShellArg(request.cacheDir)}`;
  const rest = `${target}${fields}${json}${registry}${cache}`;
  const npm = `npm view ${rest}`;
  if (request.fallback === 'never') return [npm];
  const pnpm = pnpmLinePrefixOf(pnpmOverrideOf(process.env));
  return [npm, `${pnpm} view ${rest}`];
}

async function readCommand(request: RegistryViewRequest, command: string): Promise<RegistryViewResult> {
  const result = await request.seam
    .run({
      command,
      intent: productWrite(),
      retry: 'safe',
      timeoutMs: request.timeoutMs,
      bestEffort: true,
    })
    .catch(() => undefined);
  if (result === undefined) return { ok: false, reason: 'unknown' };
  const stdout = result.exitCode === 0 ? result.stdout.trim() : '';
  if (stdout !== '' || (request.acceptEmpty === true && result.exitCode === 0)) return { ok: true, stdout };
  if (!result.timedOut && absentIn(`${result.stderr}\n${result.stdout}`)) return { ok: false, reason: 'absent' };
  return { ok: false, reason: 'unknown' };
}

async function* resultsOf(request: RegistryViewRequest): AsyncGenerator<RegistryViewResult> {
  for (const command of commandsOf(request)) yield await readCommand(request, command);
}

export function createRegistryView(options: { readonly now?: (() => number) | undefined } = {}): RegistryView {
  const now = options.now ?? clockNow;
  const clearers: Array<() => void> = [];
  return {
    async read(request) {
      let absent = false;
      for await (const result of resultsOf(request)) {
        if (result.ok) return result;
        if (result.reason === 'absent') absent = true;
      }
      return { ok: false, reason: absent ? 'absent' : 'unknown' };
    },
    readEach(request) {
      return resultsOf(request);
    },
    cache<T>(): TimedCache<T> {
      const entries = new Map<string, { readonly at: number; readonly value: T; readonly ttlMs: number }>();
      clearers.push(() => entries.clear());
      return {
        get(key: string): T | undefined {
          const entry = entries.get(key);
          if (entry === undefined || now() - entry.at >= entry.ttlMs) return undefined;
          return entry.value;
        },
        set(key: string, value: T, ttlMs: number) {
          entries.set(key, { at: now(), value, ttlMs });
        },
      };
    },
    reset() {
      for (const clear of clearers) clear();
    },
  };
}
