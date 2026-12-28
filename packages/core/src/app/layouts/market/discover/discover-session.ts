import { marketSourceOf } from '@dsh-workbench/shared';
import type { WriteOutcome } from '@dsh-workbench/shared';
import type {
  DiscoverPayload,
  MarketSourcesPayload,
} from '@dsh-workbench/shared/contract/protocol/market-index';
import { createLatestRead } from '@/shared/hooks/data/read-request';
import {
  DISCOVER_PAGE_SIZE,
  filterEntries,
  sortEntries,
  sourceFromUrl,
  visibleEntries,
  type DiscoverSort,
} from './discover-view';
import {
  armTimer,
  cancelTimer,
  createSessionListeners,
  createTimerSlot,
  sameFields,
} from '../session-kit';
import {
  installPresetOf,
  mergeKnownSources,
  selectedOf,
  snapshotComparators,
  sourceRowsOf,
  type KnownSources,
} from '../discover-session-support';
import type {
  DiscoverSession,
  DiscoverSessionDeps,
  DiscoverSnapshot,
  InstallTarget,
} from '../discover-session-types';

export type {
  DiscoverController,
  DiscoverIntents,
  DiscoverProblemView,
  DiscoverSession,
  DiscoverSessionDeps,
  DiscoverSnapshot,
  DiscoverTimers,
  DiscoverUninitialized,
  InstallTarget,
} from '../discover-session-types';

const SLOW_HINT_MS = 8_000;

export function createDiscoverSession(deps: DiscoverSessionDeps): DiscoverSession {
  const locale = deps.locale;
  let payload: DiscoverPayload | null = null;
  let loading = true;
  let slow = false;
  let failure: string | null = null;
  let query = '';
  let category: string | null = null;
  let selectedLabels: readonly string[] = [];
  let sort: DiscoverSort = 'default';
  let limit = DISCOVER_PAGE_SIZE;
  let detail: string | null = null;
  let manageOpen = false;
  let initOpen = false;
  let choice: InstallTarget | null = null;
  let notice: string | null = null;
  let addingSource = false;
  let pendingSourceId: string | null = null;
  let knownSources: KnownSources | null = null;
  let busy = false;
  let writeFailed: string | null = null;
  let started = false;
  let disposed = false;
  const slowTimer = createTimerSlot();
  let offFact: (() => void) | null = null;
  let snapshotValue: DiscoverSnapshot | null = null;
  const latestLoad = createLatestRead<DiscoverPayload>();
  const latestSources = createLatestRead<MarketSourcesPayload>();
  const listeners = createSessionListeners();

  const currentSelected = (): string | null => knownSources?.selected ?? payload?.selected ?? null;

  const snapshotNow = (): DiscoverSnapshot => {
    const entries = payload?.entries ?? [];
    const categories = [
      ...new Set(entries.flatMap((entry) => (entry.category === undefined ? [] : [entry.category]))),
    ];
    const labels = [...new Set(entries.flatMap((entry) => entry.labels))].sort();
    const filtered = filterEntries(entries, { query, category, labels: selectedLabels }, locale);
    const sorted = sortEntries(filtered, sort);
    const shown = visibleEntries(sorted, limit);
    const detailEntry = entries.find((entry) => entry.name === detail) ?? null;
    const selectedSource = payload === null ? undefined : marketSourceOf(payload);
    const problem =
      payload?.problem === undefined || payload.selected === null
        ? null
        : {
            id: payload.selected,
            kind: payload.problem.kind,
            detail:
              payload.problem.detail ??
              (payload.problem.kind === 'sandbox' ? deps.translate()('panels.discover.sandbox') : ''),
          };
    const uninitialized = (() => {
      const kind = payload?.problem?.kind;
      if (selectedSource === undefined || selectedSource.kind !== 'git') return null;
      if (kind !== 'git-empty' && kind !== 'git-missing-index') return null;
      return { path: selectedSource.path ?? 'market', empty: kind === 'git-empty' };
    })();
    const defaultBranch = payload?.problem?.branch ?? selectedSource?.ref ?? 'main';
    return {
      locale,
      payload,
      loading,
      slow,
      failure,
      sources: knownSources?.sources ?? payload?.sources ?? [],
      selected: currentSelected(),
      transports: knownSources?.transports ?? {},
      entries,
      shown,
      total: sorted.length,
      categories,
      labels,
      query,
      category,
      selectedLabels,
      sort,
      detailEntry,
      choice,
      notice,
      writeFailed,
      busy,
      addingSource,
      manageOpen,
      problem,
      uninitialized,
      defaultBranch,
      pendingSourceId,
      initOpen,
    };
  };

  const publish = (): void => {
    const next = snapshotNow();
    if (snapshotValue !== null && sameFields(snapshotValue, next, snapshotComparators)) return;
    snapshotValue = next;
    if (disposed) return;
    listeners.notify();
  };

  const startSlowTimer = (): void => {
    cancelTimer(slowTimer, deps.timers.clearTimeout);
    if (disposed) return;
    armTimer(slowTimer, deps.timers.setTimeout, SLOW_HINT_MS, () => {
      if (disposed || !loading) return;
      slow = true;
      publish();
    });
  };

  startSlowTimer();

  const beginSwitch = (): void => {
    latestLoad.cancel();
    latestSources.cancel();
    failure = null;
    payload = null;
    const wasLoading = loading;
    loading = true;
    slow = false;
    if (!wasLoading) startSlowTimer();
  };

  const loadSources = async (): Promise<void> => {
    const outcome = await latestSources.run(() => deps.readSources());
    if (outcome.kind === 'aborted') return;
    if (outcome.kind === 'error') {
      failure = deps.translate()('panels.discover.unreadable');
      publish();
      return;
    }
    const response = outcome.value;
    knownSources = mergeKnownSources(knownSources, {
      sources: sourceRowsOf(response.sources),
      selected: response.selected,
      transports: response.transports,
    });
    publish();
  };

  const load = async (force = false): Promise<void> => {
    const wasLoading = loading;
    loading = true;
    slow = false;
    failure = null;
    if (!wasLoading) startSlowTimer();
    publish();
    const outcome = await latestLoad.run(() => deps.readDiscover({ force }));
    if (outcome.kind === 'aborted') return;
    loading = false;
    slow = false;
    cancelTimer(slowTimer, deps.timers.clearTimeout);
    if (outcome.kind === 'error') {
      failure = deps.translate()('panels.discover.unreadable');
      publish();
      return;
    }
    const response = outcome.value;
    payload = response;
    knownSources = mergeKnownSources(knownSources, {
      sources: response.sources,
      selected: response.selected,
    });
    limit = DISCOVER_PAGE_SIZE;
    publish();
  };

  const sendWrite = async (body: Record<string, unknown>): Promise<WriteOutcome<unknown>> => {
    busy = true;
    writeFailed = null;
    publish();
    try {
      const outcome = await deps.writeSources(body);
      if (!outcome.ok) writeFailed = outcome.message;
      return outcome;
    } catch (error) {
      const message = deps.translate()('panels.discover.failed');
      writeFailed = message;
      return {
        ok: false,
        message,
        detail: error instanceof Error ? error.message : String(error),
        origin: 'transport',
        journaled: false,
      };
    } finally {
      busy = false;
      publish();
    }
  };

  const afterSourceWrite = async (
    before: string | null,
    outcome: WriteOutcome<unknown>,
    reload: (changed: boolean) => Promise<void>,
  ): Promise<boolean> => {
    if (!outcome.ok) return false;
    const after = selectedOf(outcome);
    const changed = after !== undefined && after !== before;
    if (changed) deps.invalidateMarketSource();
    try {
      await reload(changed);
    } finally {
      if (changed) await deps.refreshMarketSource();
    }
    return changed;
  };

  const resetViewState = (): void => {
    query = '';
    category = null;
    selectedLabels = [];
    sort = 'default';
    detail = null;
  };

  const activate = (): void => {
    if (started || disposed) return;
    started = true;
    offFact = deps.subscribeFact(() => {
      if (disposed) return;
      void load(true);
    });
    void loadSources();
    void load();
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    latestLoad.cancel();
    latestSources.cancel();
    cancelTimer(slowTimer, deps.timers.clearTimeout);
    offFact?.();
    offFact = null;
  };

  const commitSourceEdit = (
    before: string | null,
    outcome: WriteOutcome<unknown>,
  ): Promise<boolean> =>
    afterSourceWrite(before, outcome, async (changed) => {
      if (changed) resetViewState();
      await loadSources();
      if (changed) await load(true);
    });

  const runSourceAction = (
    id: string,
    request: Record<string, unknown>,
    noticeKey: 'panels.discover.sourceEnabled' | 'panels.discover.sourceReadOnly',
  ): void => {
    const before = currentSelected();
    notice = null;
    pendingSourceId = id;
    publish();
    void sendWrite(request)
      .then(async (outcome) => {
        if (!outcome.ok) return;
        const label = payload === null ? id : (marketSourceOf(payload, id)?.label ?? id);
        notice = deps.translate()(noticeKey, { label });
        publish();
        await afterSourceWrite(before, outcome, async () => {
          await loadSources();
          await load(true);
        });
      })
      .finally(() => {
        pendingSourceId = null;
        publish();
      });
  };

  const enableSource = (id: string): void => {
    runSourceAction(id, { action: 'init', id, stampOnly: true }, 'panels.discover.sourceEnabled');
  };

  const readOnlySource = (id: string): void => {
    runSourceAction(id, { action: 'read-only', id }, 'panels.discover.sourceReadOnly');
  };

  const initialize = (branch: string): void => {
    if (payload === null || payload.selected === null) return;
    const id = payload.selected;
    const before = currentSelected();
    notice = null;
    void sendWrite({ action: 'init', id, ref: branch }).then(async (outcome) => {
      if (!outcome.ok) return;
      const value = outcome.value;
      const record =
        typeof value === 'object' && value !== null
          ? (value as Readonly<Record<string, unknown>>)
          : undefined;
      const done = typeof record?.['branch'] === 'string' ? record['branch'] : branch;
      initOpen = false;
      notice = deps.translate()('panels.discover.initDone', { branch: done });
      beginSwitch();
      publish();
      await afterSourceWrite(before, outcome, async () => {
        await loadSources();
        await load(true);
      });
    });
  };

  const addSource = (url: string): void => {
    const parsed = sourceFromUrl(url);
    if (!parsed.ok) return;
    const before = currentSelected();
    notice = null;
    initOpen = false;
    const id = `source-${deps.newSourceId()}`;
    addingSource = true;
    publish();
    void sendWrite({ action: 'save', source: { ...parsed.source, id } })
      .then(async (outcome) => {
        if (!outcome.ok) return;
        await commitSourceEdit(before, outcome);
      })
      .finally(() => {
        addingSource = false;
        publish();
      });
  };

  const removeSourceById = (id: string): void => {
    const before = currentSelected();
    notice = null;
    initOpen = false;
    void sendWrite({ action: 'remove', id }).then(async (outcome) => {
      if (!outcome.ok) return;
      await commitSourceEdit(before, outcome);
    });
  };

  const selectSource = (id: string): void => {
    if (currentSelected() === id) return;
    const before = currentSelected();
    const previousPayload = payload;
    const base =
      knownSources ??
      {
        sources: payload?.sources ?? [],
        selected: payload?.selected ?? null,
        transports: {},
      };
    notice = null;
    initOpen = false;
    beginSwitch();
    knownSources = { ...base, selected: id };
    publish();
    void sendWrite({ action: 'select', id }).then(async (outcome) => {
      if (!outcome.ok) {
        loading = false;
        slow = false;
        cancelTimer(slowTimer, deps.timers.clearTimeout);
        if (knownSources !== null) knownSources = { ...knownSources, selected: before };
        payload = previousPayload;
        void loadSources();
        void load();
        return;
      }
      await afterSourceWrite(before, outcome, async (changed) => {
        if (changed) resetViewState();
        await loadSources();
        await load(true);
      });
    });
  };

  const install = (url?: string): void => {
    const current = choice;
    if (current === null) return;
    const preset = installPresetOf(current, url, locale);
    choice = null;
    notice = null;
    publish();
    deps.onAddModule(preset);
  };

  const reload = (): void => {
    notice = null;
    initOpen = false;
    void load(true);
  };

  const snapshot = (): DiscoverSnapshot => {
    if (snapshotValue === null) snapshotValue = snapshotNow();
    return snapshotValue;
  };

  return {
    snapshot,
    subscribe: listeners.subscribe,
    activate,
    dispose,
    reload,
    setQuery: (value) => {
      query = value;
      publish();
    },
    setCategory: (value) => {
      category = value;
      publish();
    },
    toggleLabel: (label) => {
      selectedLabels = selectedLabels.includes(label)
        ? selectedLabels.filter((one) => one !== label)
        : [...selectedLabels, label];
      publish();
    },
    setSort: (value) => {
      sort = value;
      publish();
    },
    showMore: () => {
      limit += DISCOVER_PAGE_SIZE;
      publish();
    },
    openDetail: (name) => {
      detail = name;
      publish();
    },
    closeDetail: () => {
      detail = null;
      publish();
    },
    setDetailEntry: (name) => {
      detail = name;
      publish();
    },
    setChoice: (value) => {
      choice = value;
      publish();
    },
    setManageOpen: (open) => {
      manageOpen = open;
      publish();
    },
    setInitOpen: (open) => {
      initOpen = open;
      publish();
    },
    initialize,
    enableSource,
    readOnlySource,
    addSource,
    removeSourceById,
    selectSource,
    install,
  };
}
