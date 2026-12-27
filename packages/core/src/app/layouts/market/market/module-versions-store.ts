import type { ApiResponse } from '@dsh-workbench/shared';
import type {
  ModuleVersion,
  ModuleVersionsPayload,
  WorkbenchSelfUpdate,
  WorkbenchVersion,
} from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { MarketInstalledPayload } from '@dsh-workbench/shared/contract/protocol/market-index';
import type { InstalledPlugin, InstalledPluginsPayload } from '@/shared/api/installed-plugins';
import {
  withMarketUpdates,
  withPreviousLatest,
  withPreviousPluginLatest,
  withPreviousWorkbenchLatest,
  withoutMarketUpdate,
} from './market-version-merge';

export type VersionsScope = 'all' | 'modules' | 'plugins';
export type VersionsPart = Exclude<VersionsScope, 'all'>;

export interface VersionsCheck {
  readonly checking: boolean;
  readonly failed: boolean;
  readonly checkedAt: number | null;
}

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

function partsOf(scope: VersionsScope): readonly VersionsPart[] {
  return scope === 'all' ? ['modules', 'plugins'] : [scope];
}

function landed(seat: VersionsCheck, ticket: number, latest: number, ok: boolean, at: number): VersionsCheck {
  return {
    checking: ticket === latest ? false : seat.checking,
    failed: !ok,
    checkedAt: ok ? at : seat.checkedAt,
  };
}

function released(seat: VersionsCheck, ticket: number, latest: number): VersionsCheck {
  return ticket === latest && seat.checking ? { ...seat, checking: false } : seat;
}

function failureTextOf(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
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
  const listeners = new Set<() => void>();
  const inFlight = new Map<string, { readonly epoch: number; readonly promise: Promise<void> }>();
  const seq: Record<VersionsPart, number> = { modules: 0, plugins: 0 };
  const checkSeq: Record<VersionsPart, number> = { modules: 0, plugins: 0 };
  const newestForceSeq: Record<VersionsPart, number> = { modules: -1, plugins: -1 };
  const newestDataSeq: Record<VersionsPart, number> = { modules: -1, plugins: -1 };
  let epoch = 0;
  let checkAllSeq = 0;
  let workbenchCheckSeq = 0;
  const marketInstalledInFlight = new Map<string, Promise<ApiResponse<MarketInstalledPayload>>>();

  function publish(next: ModuleVersionsState): void {
    state = next;
    for (const listener of [...listeners]) listener();
  }

  function checking(scope: VersionsScope): ModuleVersionsState {
    const mark = (seat: VersionsCheck): VersionsCheck => (seat.checking ? seat : { ...seat, checking: true });
    return {
      ...state,
      allChecking: scope === 'all' || state.allChecking,
      modulesCheck: scope === 'plugins' ? state.modulesCheck : mark(state.modulesCheck),
      pluginsCheck: scope === 'modules' ? state.pluginsCheck : mark(state.pluginsCheck),
    };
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

  function superseded(run: ReadRun, part: VersionsPart, ticket: number): boolean {
    if (run.kind !== 'check') return ticket < newestDataSeq[part];
    return !run.force && ticket < newestForceSeq[part];
  }

  function runRead(run: ReadRun): Promise<void> {
    const at = epoch;
    const key = readKey(run);
    const running = inFlight.get(key);
    if (!run.fresh && running !== undefined && running.epoch === at) return running.promise;
    const check = run.kind === 'check';
    const marketCheck = check || run.kind === 'source';
    const checkAllTicket = check && run.scope === 'all' ? (checkAllSeq += 1) : checkAllSeq;
    const tickets = new Map<VersionsPart, number>();
    const checkTickets = new Map<VersionsPart, number>();
    for (const part of partsOf(run.scope)) {
      const ticket = (seq[part] += 1);
      tickets.set(part, ticket);
      if (check) {
        checkSeq[part] += 1;
        checkTickets.set(part, checkSeq[part]);
      }
      if (run.force) newestForceSeq[part] = ticket;
      if (!check) newestDataSeq[part] = ticket;
    }
    if (check) publish(checking(run.scope));
    const checkSeatOf = (part: VersionsPart): VersionsCheck =>
      part === 'modules' ? state.modulesCheck : state.pluginsCheck;
    const dropped = (part: VersionsPart, ticket: number, checkTicket: number): boolean => {
      if (at === epoch && !superseded(run, part, ticket)) return false;
      const seat = released(checkSeatOf(part), checkTicket, checkSeq[part]);
      if (check && seat !== checkSeatOf(part)) {
        publish(part === 'modules' ? { ...state, modulesCheck: seat } : { ...state, pluginsCheck: seat });
      }
      return true;
    };
    const modulesTicket = tickets.get('modules');
    const pluginsTicket = tickets.get('plugins');
    const modulesCheckTicket = checkTickets.get('modules') ?? 0;
    const pluginsCheckTicket = checkTickets.get('plugins') ?? 0;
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
        ...(check
          ? {
              modulesCheck: landed(
                state.modulesCheck,
                modulesCheckTicket,
                checkSeq.modules,
                false,
                Date.now(),
              ),
            }
          : {}),
      });
    };
    const modulesRead =
      modulesTicket === undefined
        ? null
        : readModulesOnce(run.force, check, marketCheck).then((response) => {
            if (dropped('modules', modulesTicket, modulesCheckTicket)) return;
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
                ? {
                    modulesCheck: landed(
                      state.modulesCheck,
                      modulesCheckTicket,
                      checkSeq.modules,
                      payload !== null,
                      Date.now(),
                    ),
                  }
                : {}),
            });
          });
    const pluginsRead =
      pluginsTicket === undefined
        ? null
        : readPluginsOnce(run.force, check).then((response) => {
            if (dropped('plugins', pluginsTicket, pluginsCheckTicket)) return;
            if (!response.ok) {
              publish({
                ...state,
                ...(check
                  ? {
                      pluginsCheck: landed(
                        state.pluginsCheck,
                        pluginsCheckTicket,
                        checkSeq.plugins,
                        false,
                        Date.now(),
                      ),
                    }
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
                ? {
                    pluginsCheck: landed(
                      state.pluginsCheck,
                      pluginsCheckTicket,
                      checkSeq.plugins,
                      ok,
                      Date.now(),
                    ),
                  }
                : {}),
            });
          });
    const promise = Promise.all([modulesRead, pluginsRead])
      .then(() => {
        if (!check || run.scope !== 'all' || checkAllTicket !== checkAllSeq) return;
        if (!state.allChecking) return;
        publish({ ...state, allChecking: false });
      })
      .finally(() => {
        if (inFlight.get(key)?.promise === promise) inFlight.delete(key);
      });
    inFlight.set(key, { epoch: at, promise });
    return promise;
  }

  function invalidateMarketSource(): void {
    epoch += 1;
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
    const ticket = (workbenchCheckSeq += 1);
    publish({ ...state, workbenchCheck: { ...state.workbenchCheck, checking: true } });
    const failed = (): null => {
      if (ticket !== workbenchCheckSeq) return null;
      publish({
        ...state,
        workbenchCheck: { checking: false, failed: true, checkedAt: state.workbenchCheck.checkedAt },
      });
      return null;
    };
    return deps.readWorkbenchVersion(force).then(
      (response) => {
        if (ticket !== workbenchCheckSeq) return null;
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
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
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
      epoch += 1;
    },
    invalidateMarketSource,
    refreshMarketSource: () => {
      invalidateMarketSource();
      return runRead({ kind: 'source', force: false, fresh: true, scope: 'modules' });
    },
    checkWorkbench: (force = true) => runWorkbenchVersionCheck(force),
  };
}
