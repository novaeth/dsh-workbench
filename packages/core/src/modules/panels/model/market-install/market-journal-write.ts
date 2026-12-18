import { randomUUID } from 'node:crypto';
import { now, recordOf, WorkbenchDataError } from '@dsh-workbench/shared/host';
import type { MarketActionVerb } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { ActionProgressReport, MarketService } from '../market-update/market-types';
import { MarketJournal, restartKindOf, type JournalIntent } from '@/shared/api/host/market/market-journal';
import { landsImmediately } from './market-landing';

const WRITERS = new Set([
  'install',
  'update',
  'uninstall',
  'installBundle',
  'replaceBundle',
  'updateBundle',
  'removeBundle',
  'updateDependency',
  'updatePlugin',
  'uninstallPlugin',
  'updateWorkbench',
  'migrateWorkbench',
  'dismissFollowUp',
]);

function installKindOf(verb: string | undefined): 'installing' | 'installing-deps' {
  return verb === 'install-deps' ? 'installing-deps' : 'installing';
}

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

function intentOf(name: string, args: readonly unknown[], verb: string | undefined): JournalIntent {
  const value = typeof args[0] === 'string' ? args[0] : '';
  if (name === 'install' || name === 'update' || name === 'uninstall' || name === 'updateBundle') {
    return {
      target: `unit:${value}`,
      kind:
        name === 'uninstall'
          ? 'removing'
          : name === 'update'
            ? 'updating-deps'
            : name === 'updateBundle'
              ? 'updating'
              : installKindOf(verb),
      landing: name === 'uninstall' ? 'removal' : name === 'update' ? 'capability' : 'roster',
    };
  }
  if (name === 'installBundle' || name === 'replaceBundle') {
    return {
      target: `spec:${value}`,
      kind: name === 'replaceBundle' ? 'updating' : 'installing',
      landing: name === 'replaceBundle' ? 'version' : 'roster',
    };
  }
  if (name === 'removeBundle') return { target: `spec:${value}`, kind: 'removing', landing: 'removal' };
  if (name === 'updateDependency') return { target: `shared:${value}`, kind: 'updating-deps', landing: 'shared' };
  if (name === 'updatePlugin') return { target: `plugin:${value}`, kind: 'updating', landing: 'plugin' };
  if (name === 'uninstallPlugin') return { target: `plugin:${value}`, kind: 'removing', landing: 'removal' };
  if (name === 'updateWorkbench') return { target: 'workbench:self', kind: 'updating', landing: 'workbench' };
  if (name === 'migrateWorkbench') return { target: 'workbench:self', kind: 'migrating', landing: 'migration' };
  return { target: `spec:${value}`, kind: 'dismissing', landing: 'none' };
}

interface MetaLike {
  readonly requestId: string;
  readonly target: string;
  readonly verb?: string;
  readonly origin?: string;
  readonly label?: string;
}

function metaOf(args: readonly unknown[]): MetaLike | undefined {
  const last = args[args.length - 1];
  if (typeof last !== 'object' || last === null) return undefined;
  const meta = (last as { readonly meta?: unknown }).meta;
  if (typeof meta !== 'object' || meta === null) return undefined;
  const box = meta as Readonly<Record<string, unknown>>;
  if (typeof box['requestId'] !== 'string' || typeof box['target'] !== 'string') return undefined;
  return Object.assign(
    { requestId: box['requestId'], target: box['target'] },
    typeof box['verb'] === 'string' ? { verb: box['verb'] as MetaLike['verb'] } : {},
    typeof box['origin'] === 'string' ? { origin: box['origin'] } : {},
    typeof box['label'] === 'string' ? { label: box['label'] } : {},
  );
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
    ...maybeOf('action', progress.action),
    ...maybeOf('planId', progress.planId),
    source: progress.source ?? source,
    ...maybeOf('site', site),
    ...maybeOf('retryReason', progress.retryReason),
    ...maybeOf('retryDetail', progress.retryDetail),
    ...maybeOf('retryCommand', progress.retryCommand),
  };
}
function withReport(args: readonly unknown[], report: ActionProgressReport): readonly unknown[] {
  if (args.length === 0) return args;
  const last = args[args.length - 1];
  if (typeof last !== 'object' || last === null || Array.isArray(last)) return args;
  return [...args.slice(0, -1), { ...last, report }];
}

function textOf(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function versionsOf(result: unknown): { readonly version?: string; readonly beforeVersion?: string } {
  if (typeof result !== 'object' || result === null) return {};
  const box = result as Readonly<Record<string, unknown>>;
  const module = typeof box['module'] === 'object' && box['module'] !== null ? box['module'] as Readonly<Record<string, unknown>> : undefined;
  const entry = typeof box['entry'] === 'object' && box['entry'] !== null ? box['entry'] as Readonly<Record<string, unknown>> : undefined;
  const version = textOf(box['version']) ?? textOf(module?.['version']) ?? textOf(entry?.['version']);
  const beforeVersion =
    textOf(box['beforeVersion']) ??
    textOf(module?.['beforeVersion']) ??
    textOf(entry?.['beforeVersion']) ??
    textOf(box['previousVersion']);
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

function pluginPkgOf(settled: unknown, first: unknown, prop: string): string | undefined {
  const box = recordOf(settled);
  const plugin = pkgOf(box['plugin']);
  if (plugin !== undefined) return plugin;
  const module = recordOf(box['module']);
  if (module['kind'] === 'plugin') return pkgOf(module);
  if (prop === 'removeBundle' && typeof first === 'string' && first !== '') return first;
  return undefined;
}

export function withMarketJournal(market: MarketService, journal: MarketJournal): MarketService {
  return new Proxy(market, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver) as unknown;
      if (typeof prop !== 'string' || !WRITERS.has(prop) || typeof value !== 'function') {
        return typeof value === 'function' ? value.bind(target) : value;
      }
      return async (...args: readonly unknown[]) => {
        const meta = metaOf(args);
        const intent = intentOf(prop, args, meta?.verb);
        const requestId = meta?.requestId ?? randomUUID();
        const startedAt = Date.now();
        const report: ActionProgressReport = (progress) => {
          const site = new Error().stack?.split('\n').slice(2, 5).join(' | ');
          journal.activityProgress(requestId, { ...progressPayload(progress, prop, site), at: now() });
        };
        const callArgs = withReport(args, report);
        let journalTarget = meta?.target ?? intent.target;
        journal.begin({
          requestId,
          ...intent,
          target: journalTarget,
          startedAt,
          ...(meta?.verb === undefined ? {} : { verb: meta.verb as MarketActionVerb }),
          ...(meta?.origin === undefined ? {} : { origin: meta.origin }),
          ...(meta?.label === undefined ? {} : { label: meta.label }),
        });
        try {
          const result = await (value as (...inner: unknown[]) => Promise<unknown>).apply(target, callArgs as unknown[]);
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
          if (journalTarget.startsWith('spec:') && typeof unit === 'string' && unit !== '') {
            journalTarget = `unit:${unit}`;
            journal.rekey(requestId, journalTarget);
          } else if (journalTarget.startsWith('spec:')) {
            const pkg = pluginPkgOf(settled, args[0], prop);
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
          if (journalTarget.startsWith('spec:')) {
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
            prop === 'updateWorkbench' ? startedAt : undefined,
          );
          return result;
        } catch (error) {
          const facts = error instanceof WorkbenchDataError ? failureFactsIn(error.failure) : undefined;
          const output = (error instanceof WorkbenchDataError ? error.detail : undefined) ?? facts?.output;
          journal.failActivity(requestId, {
            code: 'write-failed',
            detail: error instanceof Error ? error.message : String(error),
            ...(facts === undefined ? {} : { command: facts.command, exitCode: facts.exitCode }),
            ...(output === undefined ? {} : { output }),
          });
          throw error;
        }
      };
    },
  });
}
