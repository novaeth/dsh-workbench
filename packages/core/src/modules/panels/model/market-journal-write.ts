import { randomUUID } from 'node:crypto';
import type { MarketService } from './market';
import { MarketJournal, restartKindOf, type JournalIntent } from '@/shared/api/host/market-journal';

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
  if (name === 'updateDependency') return { target: `shared:lib:${value}`, kind: 'updating-deps', landing: 'dependency' };
  if (name === 'updatePlugin') return { target: `plugin:${value}`, kind: 'updating', landing: 'plugin' };
  if (name === 'uninstallPlugin') return { target: `plugin:${value}`, kind: 'removing', landing: 'plugin' };
  if (name === 'updateWorkbench') return { target: 'workbench:self', kind: 'updating', landing: 'workbench' };
  if (name === 'migrateWorkbench') return { target: 'workbench:self', kind: 'migrating', landing: 'migration' };
  return { target: `spec:${value}`, kind: 'dismissing', landing: 'none' };
}

function removedOf(name: string, result: unknown): boolean {
  if (name === 'removeBundle' || name === 'uninstall' || name === 'uninstallPlugin') return true;
  const outcome = result as { readonly removed?: unknown } | null;
  return outcome?.removed === true;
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
        journal.begin({ requestId, ...intent });
        try {
          const result = await (value as (...inner: unknown[]) => Promise<unknown>).apply(target, args as unknown[]);
          const application = (result as { readonly change?: { readonly application?: string } } | null)?.change?.application;
          const installed = result as {
            readonly unit?: unknown;
            readonly entry?: { readonly unit?: unknown };
            readonly module?: { readonly unit?: unknown };
          } | null;
          const unit = installed?.unit ?? installed?.entry?.unit ?? installed?.module?.unit;
          if (intent.target.startsWith('spec:') && typeof unit === 'string' && unit !== '') {
            journal.rekey(requestId, `unit:${unit}`);
          }
          if (intent.landing === 'none') {
            journal.landed(requestId, removedOf(prop, result) ? 'removed' : 'installed');
            return result;
          }
          if (application === 'restart-required') {
            journal.landed(requestId, removedOf(prop, result) ? 'removed' : 'installed');
            if (intent.target !== 'workbench:self') journal.restartRequired({
              target: intent.target,
              kind: restartKindOf(intent.target),
              requestId,
              reason: 'applied',
            });
            return result;
          }
          journal.landing(requestId);
          return result;
        } catch (error) {
          journal.fail(requestId, error instanceof Error ? error.message : String(error));
          throw error;
        }
      };
    },
  });
}
