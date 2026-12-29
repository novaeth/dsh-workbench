import { messageOf } from '@dsh-workbench/shared';
import type { ApiResponse } from '@dsh-workbench/shared';
import type {
  ModuleVersion,
  ModuleVersionsPayload,
  WorkbenchSelfUpdate,
  WorkbenchVersion,
} from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { MarketInstalledPayload } from '@dsh-workbench/shared/contract/protocol/market-index';
import type { InstalledPlugin, InstalledPluginsPayload } from '@/shared/api/installed-plugins';
import { createListeners } from '@/kernel/client/store-kit';
import {
  withMarketUpdates,
  withPreviousLatest,
  withPreviousPluginLatest,
  withPreviousWorkbenchLatest,
  withoutMarketUpdate,
} from './market-version-merge';
import {
  createReadTickets,
  type ReadTicket,
  type VersionsCheck,
  type VersionsScope,
} from './module-versions-tickets';

export type { VersionsCheck, VersionsPart, VersionsScope } from './module-versions-tickets';

export type VersionsReadFailureSource = 'versions' | 'market';

export interface ModuleVersionsState {
  readonly modules: readonly ModuleVersion[] | null;
  readonly unreadable: readonly { readonly pkg: string; readonly reason: string }[];
  readonly readFailure: string | null;
  readonly readFailureSource: VersionsReadFailureSource | null;
  readonly stale: boolean;
  readonly plugins: readonly InstalledPlugin[] | null;
  readonly pluginsFailure: string | null;
  readonly workbench: WorkbenchVersion | null;
  readonly selfUpdate: WorkbenchSelfUpdate | null;
  readonly read: boolean;
  readonly allChecking: boolean;
  readonly marketProblem: MarketInstalledPayload['problem'] | null;
  readonly modulesCheck: VersionsCheck;
  readonly pluginsCheck: VersionsCheck;
  readonly workbenchCheck: VersionsCheck;
}

export interface ModuleVersionsRead {
  check?: boolean;
  force?: boolean;
  fresh?: boolean;
  scope?: VersionsScope;
}

export interface InstalledReadOptions {
  readonly fresh?: boolean;
}

export interface ModuleVersionsStoreDeps {
  readonly readModuleVersions: (
    force?: boolean,
    check?: boolean,
  ) => Promise<ApiResponse<ModuleVersionsPayload>>;
  readonly readInstalledPlugins: (
    force?: boolean,
    check?: boolean,
  ) => Promise<ApiResponse<InstalledPluginsPayload>>;
  readonly readMarketInstalled: (options?: {
    readonly check?: boolean;
    readonly force?: boolean;
  }) => Promise<ApiResponse<MarketInstalledPayload>>;
  readonly readWorkbenchVersion: (force?: boolean) => Promise<ApiResponse<ModuleVersionsPayload>>;
}

export interface ModuleVersionsStore {
  value(): ModuleVersionsState;
  subscribe(listener: () => void): () => void;
  reload(options?: ModuleVersionsRead): Promise<void>;
  bumpEpoch(): void;
  invalidateMarketSource(): void;
  refreshMarketSource(): Promise<void>;
  checkWorkbench(force?: boolean): Promise<boolean | null>;
}

const IDLE: VersionsCheck = { checking: false, failed: false, checkedAt: null };

const NOT_READ: ModuleVersionsState = {
  modules: null,
  unreadable: [],
  readFailure: null,
  readFailureSource: null,
  stale: false,
  plugins: null,
  pluginsFailure: null,
  workbench: null,
  selfUpdate: null,
  read: false,
  allChecking: false,
  marketProblem: null,
  modulesCheck: IDLE,
  pluginsCheck: IDLE,
  workbenchCheck: IDLE,
};

type ModulesReadResult =
  | {
      readonly ok: true;
      readonly versions: ApiResponse<ModuleVersionsPayload>;
      readonly market: ApiResponse<MarketInstalledPayload>;
    }
  | { readonly ok: false; readonly source: VersionsReadFailureSource; readonly message: string };

type PluginsReadResult =
  | { readonly ok: true; readonly response: ApiResponse<InstalledPluginsPayload> }
  | { readonly ok: false; readonly message: string };

interface ReadRun {
  readonly kind: 'data' | 'check' | 'source';
  readonly force: boolean;
  readonly fresh: boolean;
  readonly scope: VersionsScope;
}

function failureTextOf(reason: unknown): string {
  return messageOf(reason);
}

function settledOf<T>(
  promise: Promise<T>,
): Promise<{ readonly ok: true; readonly value: T } | { readonly ok: false; readonly reason: unknown }> {
  return promise.then(
    (value) => ({ ok: true as const, value }),
    (reason: unknown) => ({ ok: false as const, reason }),
  );
}

function readKey(run: ReadRun): string {
  return `${run.kind}:${run.scope}:${run.force ? 'force' : 'cached'}`;
}

function workbenchHasUpdate(workbench: WorkbenchVersion | null | undefined): boolean {
  if (workbench === null || workbench === undefined || workbench.local === true) return false;
  const older = workbench.diskOlder === true && workbench.running !== undefined;
  const latestBlocking =
    workbench.latestBlocked === undefined || workbench.latestBlocked.kind === 'unverified'
      ? undefined
      : workbench.latestBlocked;
  const target = older
    ? workbench.latest !== undefined && latestBlocking === undefined
      ? workbench.latest
      : workbench.running
    : workbench.latest;
  return target !== undefined && target !== workbench.installed;
}

export function createModuleVersionsStore(deps: ModuleVersionsStoreDeps): ModuleVersionsStore {
  let state: ModuleVersionsState = NOT_READ;
  const listeners = createListeners();
  const inFlight = new Map<string, { readonly epoch: number; readonly promise: Promise<void> }>();
  const tickets = createReadTickets();
  const marketInstalledInFlight = new Map<string, Promise<ApiResponse<MarketInstalledPayload>>>();

  function publish(next: ModuleVersionsState): void {
    state = next;
    listeners.notify();
  }

  function readMarketInstalledShared(
    force: boolean,
    check: boolean,
  ): Promise<ApiResponse<MarketInstalledPayload>> {
    const key = `${check ? 'check' : 'data'}:${force ? 'force' : 'ttl'}`;
    const running = marketInstalledInFlight.get(key);
    if (running !== undefined) return running;
    const promise = deps.readMarketInstalled({ check, force }).finally(() => {
      if (marketInstalledInFlight.get(key) === promise) marketInstalledInFlight.delete(key);
    });
    marketInstalledInFlight.set(key, promise);
    return promise;
  }

  async function readModulesOnce(
    force: boolean,
    check: boolean,
    marketCheck: boolean,
  ): Promise<ModulesReadResult> {
    const [versions, market] = await Promise.all([
      settledOf(deps.readModuleVersions(force, check)),
      settledOf(readMarketInstalledShared(force, marketCheck)),
    ]);
    if (!versions.ok) return { ok: false, source: 'versions', message: failureTextOf(versions.reason) };
    if (!market.ok) return { ok: false, source: 'market', message: failureTextOf(market.reason) };
    return { ok: true, versions: versions.value, market: market.value };
  }

  function readPluginsOnce(force: boolean, check: boolean): Promise<PluginsReadResult> {
    return deps.readInstalledPlugins(force, check).then(
      (response) => ({ ok: true as const, response }),
      (reason: unknown) => ({ ok: false as const, message: failureTextOf(reason) }),
    );
  }

  function runRead(run: ReadRun): Promise<void> {
    const at = tickets.epoch();
    const key = readKey(run);
    const running = inFlight.get(key);
    if (!run.fresh && running !== undefined && running.epoch === at) return running.promise;
    const check = run.kind === 'check';
    const marketCheck = check || run.kind === 'source';
    const checkAllTicket = tickets.openCheckAll(run);
    const opened = tickets.open(run);
    if (check) publish({ ...state, ...tickets.markChecking(run.scope) });
    const dropped = (ticket: ReadTicket): boolean => {
      if (ticket.epoch === tickets.epoch() && !tickets.superseded(ticket)) return false;
      if (!ticket.check) return true;
      const seat = tickets.release(ticket);
      if (seat !== undefined) {
        publish(ticket.part === 'modules' ? { ...state, modulesCheck: seat } : { ...state, pluginsCheck: seat });
      }
      return true;
    };
    const modulesTicket = opened.find((ticket) => ticket.part === 'modules');
    const pluginsTicket = opened.find((ticket) => ticket.part === 'plugins');
    const publishReadFailure = (failure: {
      readonly source: VersionsReadFailureSource;
      readonly message: string;
    }): void => {
      publish({
        ...state,
        read: true,
        readFailure: failure.message,
        readFailureSource: failure.source,
        stale: state.modules !== null,
        ...(check && modulesTicket !== undefined
          ? { modulesCheck: tickets.land(modulesTicket, { ok: false, at: Date.now() }) }
          : {}),
      });
    };
    const modulesRead =
      modulesTicket === undefined
        ? null
        : readModulesOnce(run.force, check, marketCheck).then((response) => {
            if (dropped(modulesTicket)) return;
            if (!response.ok) {
              publishReadFailure(response);
              return;
            }
            const modules = response.versions;
            const market = response.market;
            const marketFailure = market.ok === true ? null : market.error.message;
            if (modules.ok !== true) {
              publishReadFailure({ source: 'versions', message: modules.error.message });
              return;
            }
            const payload = modules;
            const listed =
              payload === null
                ? null
                : withMarketUpdates(payload.modules, market.ok === true ? market.modules : []);
            const shown =
              listed === null ? null : check ? listed : withPreviousLatest(listed, state.modules ?? []);
            publish({
              ...state,
              readFailure: marketFailure,
              readFailureSource: marketFailure === null ? null : 'market',
              stale: payload === null && state.modules !== null,
              ...(marketCheck && market.ok === true ? { marketProblem: market.problem ?? null } : {}),
              unreadable: check ? (payload?.unreadable ?? []) : state.unreadable,
              modules: shown ?? state.modules,
              workbench:
                payload === null
                  ? state.workbench
                  : check
                    ? (payload.workbench ?? null)
                    : withPreviousWorkbenchLatest(payload.workbench ?? null, state.workbench),
              selfUpdate: payload === null ? state.selfUpdate : (payload.selfUpdate ?? null),
              read: true,
              ...(check
                ? { modulesCheck: tickets.land(modulesTicket, { ok: payload !== null, at: Date.now() }) }
                : {}),
            });
          });
    const pluginsRead =
      pluginsTicket === undefined
        ? null
        : readPluginsOnce(run.force, check).then((response) => {
            if (dropped(pluginsTicket)) return;
            if (!response.ok) {
              publish({
                ...state,
                ...(check
                  ? { pluginsCheck: tickets.land(pluginsTicket, { ok: false, at: Date.now() }) }
                  : { pluginsFailure: response.message }),
              });
              return;
            }
            const payload = response.response;
            const ok = payload.ok === true;
            publish({
              ...state,
              plugins: ok
                ? check
                  ? payload.plugins
                  : withPreviousPluginLatest(payload.plugins, state.plugins ?? [])
                : state.plugins,
              pluginsFailure: ok ? null : check ? state.pluginsFailure : payload.error.message,
              ...(check
                ? { pluginsCheck: tickets.land(pluginsTicket, { ok, at: Date.now() }) }
                : {}),
            });
          });
    const promise = Promise.all([modulesRead, pluginsRead])
      .then(() => {
        if (checkAllTicket === undefined || !tickets.checkAllSettled(checkAllTicket)) return;
        publish({ ...state, allChecking: false });
      })
      .finally(() => {
        if (inFlight.get(key)?.promise === promise) inFlight.delete(key);
      });
    inFlight.set(key, { epoch: at, promise });
    return promise;
  }

  function invalidateMarketSource(): void {
    tickets.bumpEpoch();
    const modules = state.modules === null ? null : state.modules.map(withoutMarketUpdate);
    const modulesChanged =
      modules !== null && modules.some((module, index) => module !== state.modules?.[index]);
    if (
      modulesChanged ||
      state.marketProblem !== null ||
      state.readFailure !== null ||
      state.readFailureSource !== null ||
      state.stale
    ) {
      publish({
        ...state,
        ...(modules === null ? {} : { modules }),
        marketProblem: null,
        readFailure: null,
        readFailureSource: null,
        stale: false,
      });
    }
  }

  function runWorkbenchVersionCheck(force = true): Promise<boolean | null> {
    const ticket = tickets.openWorkbench();
    publish({ ...state, workbenchCheck: { ...state.workbenchCheck, checking: true } });
    const failed = (): null => {
      if (!tickets.workbenchSettled(ticket)) return null;
      publish({
        ...state,
        workbenchCheck: { checking: false, failed: true, checkedAt: state.workbenchCheck.checkedAt },
      });
      return null;
    };
    return deps.readWorkbenchVersion(force).then(
      (response) => {
        if (!tickets.workbenchSettled(ticket)) return null;
        if (response.ok !== true) return failed();
        const workbench = response.workbench ?? state.workbench;
        publish({
          ...state,
          read: true,
          ...(response.workbench === undefined ? {} : { workbench: response.workbench }),
          ...(response.selfUpdate === undefined ? {} : { selfUpdate: response.selfUpdate }),
          workbenchCheck: { checking: false, failed: false, checkedAt: Date.now() },
        });
        return workbenchHasUpdate(workbench);
      },
      failed,
    );
  }

  return {
    value: () => state,
    subscribe: (listener) => listeners.subscribe(listener),
    reload: (options = {}) => {
      if (options.check === true) {
        return runRead({
          kind: 'check',
          force: options.force === true,
          fresh: options.fresh === true,
          scope: options.scope ?? 'all',
        });
      }
      return runRead({ kind: 'data', force: false, fresh: options.fresh === true, scope: 'all' });
    },
    bumpEpoch: () => {
      tickets.bumpEpoch();
    },
    invalidateMarketSource,
    refreshMarketSource: () => {
      invalidateMarketSource();
      return runRead({ kind: 'source', force: false, fresh: true, scope: 'modules' });
    },
    checkWorkbench: (force = true) => runWorkbenchVersionCheck(force),
  };
}
