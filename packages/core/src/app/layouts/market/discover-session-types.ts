import type { ApiResponse, Translate, WriteOutcome } from '@dsh-workbench/shared';
import type {
  DiscoverEntry,
  DiscoverPayload,
  DiscoverProblem,
  DiscoverSourceRow,
  DiscoverVersionRow,
  GitTransportKind,
  MarketSourcesPayload,
} from '@dsh-workbench/shared/contract/protocol/market-index';
import type { AddModulePreset } from './add/add-module-session-types';
import type { DiscoverSort } from './discover/discover-view';
import type { StoreSession } from '@/shared/hooks/store-kit';

export interface InstallTarget {
  readonly entry: DiscoverEntry;
  readonly version: DiscoverVersionRow;
}

export interface DiscoverProblemView {
  readonly id: string;
  readonly kind: DiscoverProblem['kind'];
  readonly detail: string;
}

export interface DiscoverUninitialized {
  readonly path: string;
  readonly empty: boolean;
}

export interface DiscoverSnapshot {
  readonly locale: string;
  readonly payload: DiscoverPayload | null;
  readonly loading: boolean;
  readonly slow: boolean;
  readonly failure: string | null;
  readonly sources: readonly DiscoverSourceRow[];
  readonly selected: string | null;
  readonly transports: Readonly<Record<string, GitTransportKind>>;
  readonly entries: readonly DiscoverEntry[];
  readonly shown: readonly DiscoverEntry[];
  readonly total: number;
  readonly categories: readonly string[];
  readonly labels: readonly string[];
  readonly query: string;
  readonly category: string | null;
  readonly selectedLabels: readonly string[];
  readonly sort: DiscoverSort;
  readonly detailEntry: DiscoverEntry | null;
  readonly choice: InstallTarget | null;
  readonly notice: string | null;
  readonly writeFailed: string | null;
  readonly busy: boolean;
  readonly addingSource: boolean;
  readonly manageOpen: boolean;
  readonly problem: DiscoverProblemView | null;
  readonly uninitialized: DiscoverUninitialized | null;
  readonly defaultBranch: string;
  readonly pendingSourceId: string | null;
  readonly initOpen: boolean;
}

export interface DiscoverIntents {
  reload(): void;
  setQuery(value: string): void;
  setCategory(value: string | null): void;
  toggleLabel(label: string): void;
  setSort(sort: DiscoverSort): void;
  showMore(): void;
  openDetail(name: string): void;
  closeDetail(): void;
  setDetailEntry(name: string | null): void;
  setChoice(value: InstallTarget | null): void;
  setManageOpen(open: boolean): void;
  setInitOpen(open: boolean): void;
  initialize(branch: string): void;
  enableSource(id: string): void;
  readOnlySource(id: string): void;
  addSource(url: string): void;
  removeSourceById(id: string): void;
  selectSource(id: string): void;
  install(url?: string): void;
}

export type DiscoverController = DiscoverSnapshot & DiscoverIntents & { readonly t: Translate };

export interface DiscoverTimers {
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface DiscoverSessionDeps {
  readonly readDiscover: (options: { readonly force?: boolean | undefined }) => Promise<ApiResponse<DiscoverPayload>>;
  readonly readSources: () => Promise<ApiResponse<MarketSourcesPayload>>;
  readonly writeSources: (body: Record<string, unknown>) => Promise<WriteOutcome<unknown>>;
  readonly subscribeFact: (listener: () => void) => () => void;
  readonly invalidateMarketSource: () => void;
  readonly refreshMarketSource: () => Promise<void>;
  readonly onAddModule: (preset: AddModulePreset) => void;
  readonly translate: () => Translate;
  readonly locale: string;
  readonly newSourceId: () => string;
  readonly timers: DiscoverTimers;
}

export interface DiscoverSession extends DiscoverIntents, StoreSession<DiscoverSnapshot> {
  activate(): void;
}
