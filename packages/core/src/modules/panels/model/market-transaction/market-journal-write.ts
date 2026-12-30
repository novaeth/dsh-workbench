import { messageOf } from '@dsh-workbench/shared/host-internal/base';
import { randomUUID } from 'node:crypto';
import {
  progressCategoryOf,
  recordOf,
  targetBodyOfKind,
  text,
} from '@dsh-workbench/shared/host-internal/base';
import { WorkbenchDataError } from '@dsh-workbench/shared/host-internal/data';
import { now } from '@dsh-workbench/shared/host-internal/runtime';
import type { ActionProgressReport, MarketService } from './market-types';
import type { MarketWriteBundleOptions, MarketWriteSupplyOptions, MarketWriter } from '../market-write/intent';
import { MARKET_WRITE_BINDINGS, type MarketWriteBinding, type MarketWriteMethod } from '../market-write/actions';
import { restartKindOf, type MarketWriteFace } from '@/shared/api/host/market/market-journal';
import { landsImmediately } from './market-landing';

interface FailureFacts {
  readonly command: string;
  readonly exitCode: number | null;
  readonly output: string;
}

function failureFactsIn(value: unknown): FailureFacts | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const row = value as Record<string, unknown>;
  const { command, exitCode, output } = row;
  if (typeof command !== 'string' || typeof output !== 'string') return undefined;
  if (exitCode !== null && typeof exitCode !== 'number') return undefined;
  return { command, exitCode, output };
}


function maybeOf<T>(key: string, value: T | undefined): Record<string, T> {
  return value === undefined ? {} : { [key]: value };
}

function progressPayload(
  progress: Parameters<ActionProgressReport>[0],
  source: string,
  site: string | undefined,
) {
  return {
    kind: 'steps' as const,
    done: progress.done,
    total: progress.total,
    stage: progress.stage,
    category: progressCategoryOf(progress, 'prepare'),
    ...maybeOf('action', progress.action),
    ...maybeOf('planId', progress.planId),
    source: progress.source ?? source,
    ...maybeOf('site', site),
    ...maybeOf('retryReason', progress.retryReason),
    ...maybeOf('retryDetail', progress.retryDetail),
    ...maybeOf('retryCommand', progress.retryCommand),
  };
}
function versionsOf(result: unknown): { readonly version?: string; readonly beforeVersion?: string } {
  if (typeof result !== 'object' || result === null) return {};
  const box = result as Readonly<Record<string, unknown>>;
  const module = typeof box['module'] === 'object' && box['module'] !== null ? box['module'] as Readonly<Record<string, unknown>> : undefined;
  const entry = typeof box['entry'] === 'object' && box['entry'] !== null ? box['entry'] as Readonly<Record<string, unknown>> : undefined;
  const version = (text(box['version']) || undefined) ?? (text(module?.['version']) || undefined) ?? (text(entry?.['version']) || undefined);
  const beforeVersion =
    (text(box['beforeVersion']) || undefined) ??
    (text(module?.['beforeVersion']) || undefined) ??
    (text(entry?.['beforeVersion']) || undefined) ??
    (text(box['previousVersion']) || undefined);
  return {
    ...(version === undefined ? {} : { version }),
    ...(beforeVersion === undefined ? {} : { beforeVersion }),
  };
}

function applicationOf(result: unknown): {
  readonly application?: string;
  readonly errorCode?: string;
  readonly errorDetail?: string;
  readonly command?: string;
  readonly exitCode?: number | null;
  readonly output?: string;
} {
  if (typeof result !== 'object' || result === null) return {};
  const change = (result as { readonly change?: unknown }).change;
  if (typeof change !== 'object' || change === null) return {};
  const box = change as Readonly<Record<string, unknown>>;
  const out: {
    application?: string;
    errorCode?: string;
    errorDetail?: string;
    command?: string;
    exitCode?: number | null;
    output?: string;
  } = {};
  for (const key of ['application', 'errorCode', 'errorDetail'] as const) {
    const value = box[key];
    if (typeof value === 'string') out[key] = value;
  }
  const packageResult = box['packageResult'];
  if (typeof packageResult === 'object' && packageResult !== null) {
    const row = packageResult as Readonly<Record<string, unknown>>;
    if (typeof row['command'] === 'string') out.command = row['command'];
    if (typeof row['output'] === 'string') out.output = row['output'];
    const exitCode = row['exitCode'];
    if (typeof exitCode === 'number' || exitCode === null) out.exitCode = exitCode;
  }
  return out;
}

function pkgOf(value: unknown): string | undefined {
  const pkg = recordOf(value)['pkg'];
  return typeof pkg === 'string' && pkg !== '' ? pkg : undefined;
}

function pluginPkgOf(settled: unknown, fallbackPkg: string | undefined): string | undefined {
  const box = recordOf(settled);
  const plugin = pkgOf(box['plugin']);
  if (plugin !== undefined) return plugin;
  const module = recordOf(box['module']);
  if (module['kind'] === 'plugin') return pkgOf(module);
  return fallbackPkg;
}

interface JournalContext {
  readonly method: string;
  readonly fallbackPkg?: string | undefined;
  readonly selfUpdate?: boolean | undefined;
}

async function journaled<T, O extends MarketWriteSupplyOptions | MarketWriteBundleOptions>(
  journal: MarketWriteFace,
  options: O,
  run: (options: O) => Promise<T>,
  context: JournalContext,
): Promise<T> {
  const intent = options.intent;
  const requestId = intent.requestId ?? randomUUID();
  const startedAt = Date.now();
  const report: ActionProgressReport = (progress) => {
    const site = new Error().stack?.split('\n').slice(2, 5).join(' | ');
    journal.activityProgress(requestId, { ...progressPayload(progress, context.method, site), at: now() });
  };
  const callOptions = { ...options, report } as O;
  let journalTarget = intent.target;
  journal.begin({
    requestId,
    target: journalTarget,
    kind: intent.kind,
    landing: intent.landing,
    startedAt,
    ...(intent.verb === undefined ? {} : { verb: intent.verb }),
    ...(intent.origin === undefined ? {} : { origin: intent.origin }),
    ...(intent.label === undefined ? {} : { label: intent.label }),
  });
  try {
    const result = await run(callOptions);
    const box = typeof result === 'object' && result !== null ? (result as Readonly<Record<string, unknown>>) : {};
    const settled =
      box['kind'] === 'bundle' && typeof box['outcome'] === 'object' && box['outcome'] !== null
        ? box['outcome']
        : box['kind'] === 'module' && typeof box['entry'] === 'object' && box['entry'] !== null
          ? box['entry']
          : result;
    const change = applicationOf(settled);
    const installed = settled as {
      readonly unit?: unknown;
      readonly entry?: { readonly unit?: unknown };
      readonly module?: { readonly unit?: unknown };
    } | null;
    const unit = installed?.unit ?? installed?.entry?.unit ?? installed?.module?.unit;
    if (targetBodyOfKind(journalTarget, 'spec') !== undefined && typeof unit === 'string' && unit !== '') {
      journalTarget = `unit:${unit}`;
      journal.rekey(requestId, journalTarget);
    } else if (targetBodyOfKind(journalTarget, 'spec') !== undefined) {
      const pkg = pluginPkgOf(settled, context.fallbackPkg);
      if (pkg !== undefined) {
        journalTarget = `plugin:${pkg}`;
        journal.rekey(requestId, journalTarget, intent.kind === 'removing' ? 'removal' : 'plugin');
      }
    }
    const failure = change.errorDetail ?? change.errorCode ?? change.application;
    if (change.application === 'cancelled') {
      journal.cancelActivity(requestId);
      return result;
    }
    if (change.application === 'overridden') {
      journal.overriddenActivity(requestId);
      return result;
    }
    if (change.application === 'failed') {
      journal.failActivity(requestId, {
        code: 'write-failed',
        detail: failure,
        ...(change.command === undefined ? {} : { command: change.command }),
        ...(change.exitCode === undefined ? {} : { exitCode: change.exitCode }),
        ...(change.output === undefined ? {} : { output: change.output }),
      });
      return result;
    }
    if (targetBodyOfKind(journalTarget, 'spec') !== undefined) {
      journal.landed(requestId);
      return result;
    }
    const { version, beforeVersion } = versionsOf(settled);
    const restart = (): void => {
      if (journalTarget === 'workbench:self' || intent.kind === 'removing') return;
      journal.restartRequired({
        target: journalTarget,
        kind: restartKindOf(journalTarget),
        requestId,
        reason: version === undefined && beforeVersion === undefined ? 'unknown' : 'applied',
        ...(version === undefined ? {} : { version }),
        ...(beforeVersion === undefined ? {} : { beforeVersion }),
      });
    };
    if (landsImmediately(intent.landing)) {
      journal.landed(requestId);
      if (change.application === 'restart-required') restart();
      return result;
    }
    if (change.application === 'restart-required' && journalTarget !== 'workbench:self') {
      journal.landed(requestId);
      restart();
      return result;
    }
    journal.landing(
      requestId,
      version,
      beforeVersion,
      context.selfUpdate === true ? startedAt : undefined,
    );
    return result;
  } catch (error) {
    const facts = error instanceof WorkbenchDataError ? failureFactsIn(error.failure) : undefined;
    const output = (error instanceof WorkbenchDataError ? error.detail : undefined) ?? facts?.output;
    journal.failActivity(requestId, {
      code: 'write-failed',
      detail: messageOf(error),
      ...(facts === undefined ? {} : { command: facts.command, exitCode: facts.exitCode }),
      ...(output === undefined ? {} : { output }),
    });
    throw error;
  }
}

type MethodCall = (...args: unknown[]) => Promise<unknown>;

function serviceCallOf(market: MarketService, method: MarketWriteMethod): MethodCall {
  return (...args) => (market[method] as unknown as MethodCall)(...args);
}

function journaledMethod(binding: MarketWriteBinding, market: MarketService, journal: MarketWriteFace) {
  const call = serviceCallOf(market, binding.method);
  const method = binding.method;
  const journalBinding = binding.journal;
  if (journalBinding.form === 'none') {
    return (id: string) => call(id);
  }
  if (journalBinding.form === 'options') {
    return (options: MarketWriteSupplyOptions) =>
      journaled(journal, options, (next) => call(next), { method });
  }
  const context = journalBinding.context;
  return (id: string, options: MarketWriteSupplyOptions | MarketWriteBundleOptions) =>
    journaled(journal, options, (next) => call(id, next), {
      method,
      ...(context === 'selfUpdate' ? { selfUpdate: true } : {}),
      ...(context === 'fallbackPkg' ? { fallbackPkg: id } : {}),
    });
}

export function withMarketJournal(market: MarketService, journal: MarketWriteFace): MarketWriter {
  const writer: Record<string, unknown> = { list: () => market.list() };
  for (const binding of Object.values(MARKET_WRITE_BINDINGS)) {
    writer[binding.method] = journaledMethod(binding, market, journal);
  }
  return writer as unknown as MarketWriter;
}
