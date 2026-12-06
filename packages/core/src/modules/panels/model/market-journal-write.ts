import { randomUUID } from 'node:crypto';
import type { MarketService } from './market';
import { MarketJournal, restartKindOf, type JournalIntent } from '@/shared/api/host/market-journal';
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

function intentOf(name: string, args: readonly unknown[]): JournalIntent {
  const value = typeof args[0] === 'string' ? args[0] : '';
  if (name === 'install' || name === 'update' || name === 'uninstall' || name === 'updateBundle') {
    return { target: `unit:${value}`, kind: name === 'uninstall' ? 'removing' : name === 'update' ? 'updating' : 'installing', landing: name === 'uninstall' ? 'removal' : name === 'update' ? 'version' : 'roster' };
  }
  if (name === 'installBundle' || name === 'replaceBundle') {
    return { target: `spec:${value}`, kind: 'installing', landing: name === 'replaceBundle' ? 'version' : 'roster' };
  }
  if (name === 'removeBundle') return { target: `spec:${value}`, kind: 'removing', landing: 'removal' };
  if (name === 'updateDependency') return { target: `shared:${value}`, kind: 'updating-deps', landing: 'shared' };
  if (name === 'updatePlugin') return { target: `plugin:${value}`, kind: 'updating', landing: 'plugin' };
  if (name === 'uninstallPlugin') return { target: `plugin:${value}`, kind: 'removing', landing: 'removal' };
  if (name === 'updateWorkbench') return { target: 'workbench:self', kind: 'updating', landing: 'workbench' };
  if (name === 'migrateWorkbench') return { target: 'workbench:self', kind: 'migrating', landing: 'migration' };
  return { target: `spec:${value}`, kind: 'dismissing', landing: 'none' };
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

function removedOf(name: string, result: unknown): boolean {
  if (name === 'removeBundle' || name === 'uninstall' || name === 'uninstallPlugin') return true;
  const outcome = result as { readonly removed?: unknown } | null;
  return outcome?.removed === true;
}

function applicationOf(result: unknown): {
  readonly application?: string;
  readonly errorCode?: string;
  readonly errorDetail?: string;
} {
  if (typeof result !== 'object' || result === null) return {};
  const change = (result as { readonly change?: unknown }).change;
  if (typeof change !== 'object' || change === null) return {};
  const box = change as Readonly<Record<string, unknown>>;
  return {
    ...(typeof box['application'] === 'string' ? { application: box['application'] } : {}),
    ...(typeof box['errorCode'] === 'string' ? { errorCode: box['errorCode'] } : {}),
    ...(typeof box['errorDetail'] === 'string' ? { errorDetail: box['errorDetail'] } : {}),
  };
}

export function withMarketJournal(market: MarketService, journal: MarketJournal): MarketService {
  return new Proxy(market, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver) as unknown;
      if (typeof prop !== 'string' || !WRITERS.has(prop) || typeof value !== 'function') {
        return typeof value === 'function' ? value.bind(target) : value;
      }
      return async (...args: readonly unknown[]) => {
        const intent = intentOf(prop, args);
        const requestId = randomUUID();
        let journalTarget = intent.target;
        journal.begin({ requestId, ...intent });
        try {
          const result = await (value as (...inner: unknown[]) => Promise<unknown>).apply(target, args as unknown[]);
          const change = applicationOf(result);
          const installed = result as {
            readonly unit?: unknown;
            readonly entry?: { readonly unit?: unknown };
            readonly module?: { readonly unit?: unknown };
          } | null;
          const unit = installed?.unit ?? installed?.entry?.unit ?? installed?.module?.unit;
          if (journalTarget.startsWith('spec:') && typeof unit === 'string' && unit !== '') {
            journalTarget = `unit:${unit}`;
            journal.rekey(requestId, journalTarget);
          }
          const failure = change.errorDetail ?? change.errorCode ?? change.application;
          if (change.application === 'cancelled') {
            journal.cancel(requestId);
            return result;
          }
          if (change.application === 'failed' || change.application === 'overridden') {
            journal.fail(requestId, failure);
            return result;
          }
          const { version, beforeVersion } = versionsOf(result);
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
            journal.landed(requestId, removedOf(prop, result) ? 'removed' : 'installed');
            if (change.application === 'restart-required') restart();
            return result;
          }
          if (change.application === 'restart-required') {
            journal.landed(requestId, removedOf(prop, result) ? 'removed' : 'installed');
            restart();
            return result;
          }
          journal.landing(requestId, version, beforeVersion);
          return result;
        } catch (error) {
          journal.fail(requestId, error instanceof Error ? error.message : String(error));
          throw error;
        }
      };
    },
  });
}
