import type { ApiResponse, Translate, WriteOutcome } from '@dsh-workbench/shared';
import type {
  DiscoverEntry,
  DiscoverPayload,
  DiscoverSourceRow,
  DiscoverVersionRow,
  MarketSourcesPayload,
} from '@dsh-workbench/shared/contract/protocol/market-index';
import type { DiscoverSessionDeps } from '../discover/discover-session';
import type { AddModulePreset } from '../add/add-module-session-types';

export const SOURCE_A: DiscoverSourceRow = {
  id: 'a',
  label: 'A',
  kind: 'git',
  url: 'git@example:a.git',
  writable: null,
};

export const SOURCE_B: DiscoverSourceRow = {
  id: 'b',
  label: 'B',
  kind: 'git',
  url: 'git@example:b.git',
  writable: null,
};

export const VERSION: DiscoverVersionRow = {
  version: '1.0.0',
  source: { type: 'npm' },
  compat: 'ok',
  install: 'not-installed',
  prerelease: false,
};

export const ENTRY: DiscoverEntry = {
  name: '@a/entry',
  title: { zh: '甲', en: 'Alpha' },
  description: { zh: '描述', en: 'description' },
  labels: ['one'],
  versions: [VERSION],
  latestVersion: '1.0.0',
};

export interface DiscoverFakeTimers {
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  advance(ms: number): void;
  pending(): number;
}

export function discoverTimers(): DiscoverFakeTimers {
  let time = 0;
  let seq = 0;
  const due = new Map<number, { readonly at: number; readonly run: () => void }>();
  return {
    setTimeout: (run, ms) => {
      seq += 1;
      due.set(seq, { at: time + ms, run });
      return seq;
    },
    clearTimeout: (handle) => {
      due.delete(handle as number);
    },
    pending: () => due.size,
    advance: (ms) => {
      const target = time + ms;
      for (;;) {
        const next = [...due.entries()]
          .filter(([, timer]) => timer.at <= target)
          .sort((left, right) => left[1].at - right[1].at)[0];
        if (next === undefined) break;
        due.delete(next[0]);
        time = next[1].at;
        next[1].run();
      }
      time = target;
    },
  };
}

export function discoverHarness(overrides: Partial<DiscoverSessionDeps> = {}) {
  const timers = discoverTimers();
  const order: string[] = [];
  const discoverReads: Array<{ readonly force?: boolean | undefined }> = [];
  const writes: Array<Record<string, unknown>> = [];
  const presets: AddModulePreset[] = [];
  let invalidations = 0;
  let refreshes = 0;
  const factListeners = new Set<() => void>();
  const reads = { discover: 0, sources: 0 };
  const translate = ((key: string, params?: Readonly<Record<string, string>>) =>
    params === undefined
      ? key
      : `${key}:${Object.entries(params)
          .map(([name, value]) => `${name}=${value}`)
          .join(',')}`) as Translate;
  const deps: DiscoverSessionDeps = {
    readDiscover: (options) => {
      reads.discover += 1;
      order.push('discover');
      discoverReads.push(options);
      const read = overrides.readDiscover;
      if (read !== undefined) return read(options);
      return Promise.resolve<ApiResponse<DiscoverPayload>>({
        ok: true,
        state: 'ready',
        sources: [SOURCE_A, SOURCE_B],
        selected: 'a',
        entries: [ENTRY],
        fetchedAt: 1,
      });
    },
    readSources: () => {
      reads.sources += 1;
      order.push('sources');
      const read = overrides.readSources;
      if (read !== undefined) return read();
      return Promise.resolve<ApiResponse<MarketSourcesPayload>>({
        ok: true,
        sources: [SOURCE_A, SOURCE_B],
        selected: 'a',
      });
    },
    writeSources: (body) => {
      order.push('write');
      writes.push(body);
      const write = overrides.writeSources;
      if (write !== undefined) return write(body);
      return Promise.resolve<WriteOutcome<unknown>>({ ok: true, value: { selected: 'a' } });
    },
    subscribeFact: (listener) => {
      factListeners.add(listener);
      return () => {
        factListeners.delete(listener);
      };
    },
    invalidateMarketSource: () => {
      invalidations += 1;
      order.push('invalidate');
      overrides.invalidateMarketSource?.();
    },
    refreshMarketSource: () => {
      refreshes += 1;
      order.push('refresh');
      return overrides.refreshMarketSource?.() ?? Promise.resolve();
    },
    onAddModule: (preset) => {
      presets.push(preset);
      overrides.onAddModule?.(preset);
    },
    translate: overrides.translate ?? (() => translate),
    locale: overrides.locale ?? 'zh',
    newSourceId: overrides.newSourceId ?? (() => 'fixed'),
    timers: overrides.timers ?? timers,
  };
  return {
    deps,
    timers,
    order,
    discoverReads,
    writes,
    presets,
    reads,
    factListeners,
    invalidations: () => invalidations,
    refreshes: () => refreshes,
    emitFact: () => {
      for (const listener of [...factListeners]) listener();
    },
  };
}
