import { marketInstallTarget } from '@dsh-workbench/shared';
import type { Translate, WriteOutcome } from '@dsh-workbench/shared';
import type { BundleChange } from '@/kernel/contract/bundle-install';
import type { MarketFailure, MarketRow } from '../market-rows/market-row-types';
import { marketRowTitle, type MarketRowAction } from '../market-rows/market-rows';
import { changeFailure, changeOf } from './market-change';
import { installCardOf, updateStuckCardOf } from '../failure/failure-card-text';
import { updateVerdictOf, updateVerdictText, type UpdatedModule } from '../market-rows/market-update-verdict';
import { toastKeyOfAction, toastTextOf, verbOfAction } from '../market-rows/market-view-text';
import { holdOf, type HeldRow, type Pending } from '../market-rows/market-pending-rows';
import { marketActionRuntime, type MarketActionBegin } from './market-action-runtime';
import type { MarketActionRuntime } from './market-action-runtime';
import { REMOVAL_ACTIONS, awaitsReadBack, swapUntil } from './market-settle';
import type { MarketReloadOptions } from '../../market/market/use-market-reload';

const STEADY_ACTIONS: ReadonlySet<MarketRowAction> = new Set<MarketRowAction>([
  'update',
  'update-bundle',
  'install-version',
]);

function assumedApplied(action: MarketRowAction): boolean {
  return (
    action === 'update' ||
    action === 'update-bundle' ||
    action === 'update-dependency' ||
    action === 'update-plugin' ||
    REMOVAL_ACTIONS.has(action)
  );
}

function recordOf(value: unknown): Readonly<Record<string, unknown>> | undefined {
  return typeof value === 'object' && value !== null ? (value as Readonly<Record<string, unknown>>) : undefined;
}

function moduleOf(value: unknown): UpdatedModule | undefined {
  const module = recordOf(recordOf(value)?.module);
  if (module === undefined) return undefined;
  return {
    ...(typeof module.kind === 'string' ? { kind: module.kind } : {}),
    ...(typeof module.pkg === 'string' ? { pkg: module.pkg } : {}),
    ...(typeof module.version === 'string' ? { version: module.version } : {}),
  };
}

function restoredOf(value: unknown): string | undefined {
  const restored = recordOf(value)?.restored;
  return typeof restored === 'string' && restored !== '' ? restored : undefined;
}

function remedyOf(value: unknown): { readonly command: string } | undefined {
  const command = recordOf(recordOf(value)?.remedy)?.command;
  return typeof command === 'string' && command !== '' ? { command } : undefined;
}

export interface MarketActSeats {
  readonly setPending: (next: Pending | null) => void;
  readonly setHeld: (next: HeldRow | undefined) => void;
  readonly setConfirming: (next: string | null) => void;
  readonly setFailed: (next: MarketFailure | null) => void;
  readonly setNotice: (next: string | null) => void;
}

export interface MarketActOptions {
  readonly t: Translate;
  readonly rowOf: (id: string) => MarketRow | undefined;
  readonly seats: MarketActSeats;
  readonly send: (body: Record<string, unknown>) => Promise<WriteOutcome<unknown>>;
  readonly onChanged: (options?: MarketReloadOptions) => void;
  readonly runtime?: MarketActionRuntime | null | undefined;
}

export interface MarketActRunOptions {
  readonly approvedBuilds?: readonly string[] | undefined;
}

export interface MarketAct {
  (id: string, action: MarketRowAction, options?: MarketActRunOptions): Promise<void>;
  many(ids: readonly string[], action: MarketRowAction): Promise<void>;
}

export function marketActOf(options: MarketActOptions): MarketAct {
  const { t, rowOf, seats, send, onChanged } = options;
  const runtime = options.runtime === undefined ? marketActionRuntime() : options.runtime;
  const sets = { ...seats };
  let quiet = false;
  let batchFailureSink: ((failure: MarketFailure) => void) | undefined;
  let batchCollector: MarketActionBegin[] | undefined;
  const changed = (reload?: MarketReloadOptions): void => {
    if (!quiet) onChanged(reload);
  };
  const act = async (id: string, action: MarketRowAction, options?: MarketActRunOptions): Promise<void> => {
    const row = rowOf(id);
    const label = row === undefined ? undefined : marketRowTitle(row, t);
    const dependency = action === 'update-dependency';
    const dependencyIds = dependency ? (row?.dependencyIds ?? []) : [];
    const requestId = globalThis.crypto.randomUUID();
    batchCollector?.push({ requestId, target: id, action });
    const next: Pending = {
      id,
      action,
      since: Date.now(),
      requestId,
      ...(row?.titleKey === undefined ? {} : { titleKey: row.titleKey }),
      ...(label === undefined ? {} : { label }),
      ...(row?.pkg === undefined ? {} : { pkg: row.pkg }),
      ...(row?.version?.installed === undefined ? {} : { version: row.version.installed }),
      ...(row?.version?.latest === undefined ? {} : { latest: row.version.latest }),
      ...(dependencyIds.length === 0 ? {} : { targets: dependencyIds }),
      ...(toastKeyOfAction(row, action) === undefined ? {} : { toastKey: toastKeyOfAction(row, action) }),
      ...(row === undefined || !STEADY_ACTIONS.has(action)
        ? {}
        : { row: label === undefined ? row : { ...row, label } }),
    };
    sets.setPending(next);
    sets.setConfirming(null);
    sets.setFailed(null);
    sets.setNotice(null);
    const byName =
      action === 'remove-bundle' ||
      action === 'update-plugin' ||
      action === 'uninstall-plugin' ||
      action === 'update-workbench' ||
      action === 'migrate-workbench';
    const market = action === 'install-version' ? row?.market : undefined;
    const marketSpec =
      market === undefined || row?.pkg === undefined
        ? undefined
        : marketInstallTarget(row.pkg, market.version, market.source).spec;
    const spec = (action === 'install-version' ? row?.reinstall : undefined) ?? marketSpec;
    if (action === 'install-version' && spec === undefined) {
      sets.setPending(null);
      sets.setFailed({ id, message: t('panels.market.failed', { reason: t('panels.market.noMarketSource') }) });
      return;
    }
    const builds = options?.approvedBuilds === undefined ? {} : { approvedBuilds: [...options.approvedBuilds] };
    const verb = verbOfAction(row, action);
    const labelOf = label === undefined ? {} : { label };
    const bodyOf = (target: string): Record<string, unknown> =>
      action === 'dismiss-followup'
        ? { action, id: row?.followUp?.id ?? '', requestId, verb, ...labelOf, ...builds }
        : dependency
          ? { action, id: target, requestId, verb, origin: id, ...labelOf, ...builds }
          : byName
            ? {
                action,
                name: row?.pkg ?? '',
                requestId,
                verb,
                ...labelOf,
                ...builds,
              }
            : spec === undefined
              ? { action, unit: target, requestId, verb, ...labelOf, ...builds }
              : {
                  action,
                  spec,
                  requestId,
                  verb,
                  ...labelOf,
                  ...(market?.route === undefined ? {} : { route: market.route }),
                  ...builds,
                };
    const targets = dependencyIds.length > 0 ? dependencyIds : [id];
    let outcome = await send(bodyOf(targets[0] ?? id));
    for (const target of targets.slice(1)) {
      if (!outcome.ok) break;
      outcome = await send(bodyOf(target));
    }
    if (!outcome.ok) {
      changed({ force: true });
      if (outcome.origin === 'transport') {
        if (batchCollector === undefined) {
          runtime?.begin(
            [{ requestId, target: id, action }],
            toastTextOf(action, label, t, undefined, next.toastKey),
          );
        }
        return;
      }
      sets.setPending(null);
      sets.setHeld(undefined);
      const failure: MarketFailure = {
        id,
        action,
        retry: action,
        message: t('panels.market.failed', { reason: outcome.message }),
        ...(outcome.requestId === undefined ? {} : { requestId: outcome.requestId }),
        ...(outcome.detail === undefined ? {} : { detail: outcome.detail }),
        ...(outcome.failure === undefined ? {} : { failure: outcome.failure }),
        ...(outcome.pendingBuilds === undefined ? {} : { pendingBuilds: outcome.pendingBuilds }),
      };
      if (outcome.journaled === true) {
        if (outcome.pendingBuilds === undefined) batchFailureSink?.(failure);
        sets.setFailed(outcome.pendingBuilds === undefined ? null : failure);
        return;
      }
      sets.setFailed(failure);
      return;
    }
    const value = outcome.value;
    if (action === 'dismiss-followup') {
      changed({ force: true });
      sets.setPending(null);
      sets.setHeld(undefined);
      sets.setNotice(t('panels.market.dismissed'));
      return;
    }
    if (action === 'migrate-workbench') {
      const added = recordOf(value)?.['added'];
      changed({ force: true });
      sets.setPending(null);
      sets.setHeld(undefined);
      sets.setNotice(
        typeof added === 'number'
          ? t('panels.market.migrateDone', { added: String(added) })
          : t('panels.market.migrateDoneNoCount'),
      );
      return;
    }
    const change: BundleChange | undefined = changeOf(value);
    const remedy = remedyOf(value);
    const verdict = updateVerdictOf({
      action,
      change,
      module: moduleOf(value),
      restored: restoredOf(value),
      clicked: next.version,
      latest: next.latest,
    });
    const failure = updateVerdictText(verdict, t, {
      ...(next.version === undefined ? {} : { from: next.version }),
      ...(next.latest === undefined ? {} : { latest: next.latest }),
    });
    const cardOf = (fact?: string) =>
      remedy === undefined || (verdict.kind !== 'no-change' && verdict.kind !== 'failed')
        ? {}
        : {
            card: updateStuckCardOf(t, {
              command: remedy.command,
              ...(fact === undefined ? {} : { fact }),
              ...(next.version === undefined ? {} : { from: next.version }),
              ...(next.latest === undefined ? {} : { latest: next.latest }),
            }),
          };
    const depRefresh =
      typeof value === 'object' && value !== null && 'depRefresh' in value
        ? (value as { depRefresh?: { state: string; reason: string } }).depRefresh
        : undefined;
    changed({ force: true });
    if (depRefresh !== undefined) {
      sets.setPending(null);
      sets.setHeld(undefined);
      sets.setFailed({
        id,
        action,
        retry: 'update-dependency',
        message: t('panels.market.depRefreshFailed'),
        detail: depRefresh.reason,
      });
      return;
    }
    if (failure !== undefined) {
      sets.setPending(null);
      sets.setHeld(undefined);
      sets.setFailed({
        id,
        message: failure,
        ...cardOf(),
        ...(change?.pendingBuilds === undefined ? {} : { pendingBuilds: change.pendingBuilds, action }),
      });
      return;
    }
    const until = swapUntil(action, change?.application, next.latest);
    const application = change?.application ?? (assumedApplied(action) ? 'applied' : undefined);
    const readBack = awaitsReadBack(action, application, next.version);
    sets.setPending(
      until === undefined && !readBack
        ? null
        : {
            ...next,
            ...(until === undefined ? {} : { until }),
            ...(readBack ? { readBack: true } : {}),
          },
    );
    if ((until !== undefined || readBack) && batchCollector === undefined) {
      runtime?.begin(
        [{ requestId, target: id, action }],
        toastTextOf(action, label, t, undefined, next.toastKey),
      );
    }
    sets.setHeld(readBack ? undefined : holdOf(next, change?.application));
    const reason = changeFailure(change, t);
    if (reason !== undefined) {
      const stuck = cardOf(reason);
      const install = stuck.card === undefined ? installCardOf(change, t, reason) : undefined;
      sets.setFailed({
        id,
        message: t('panels.market.failed', { reason }),
        ...stuck,
        ...(install === undefined ? {} : { card: install }),
        ...(change?.pendingBuilds === undefined ? {} : { pendingBuilds: change.pendingBuilds, action }),
      });
      return;
    }
  };

  const many = async (ids: readonly string[], action: MarketRowAction): Promise<void> => {
    if (ids.length === 0) return;
    const since = Date.now();
    quiet = true;
    const failures: MarketFailure[] = [];
    const collected: MarketActionBegin[] = [];
    const record = sets.setFailed;
    sets.setFailed = (next) => {
      if (next !== null) failures.push(next);
      record(next);
    };
    batchFailureSink = (failure) => failures.push(failure);
    batchCollector = collected;
    try {
      for (const id of ids) await act(id, action);
    } finally {
      sets.setFailed = record;
      batchFailureSink = undefined;
      batchCollector = undefined;
      quiet = false;
    }
    if (failures.length > 0) {
      const first = failures[0];
      sets.setPending(null);
      if (first !== undefined) {
        sets.setFailed({
          id: first.id,
          ...(first.action === undefined ? {} : { action: first.action }),
          ...(first.retry === undefined ? {} : { retry: first.retry }),
          ...(first.pendingBuilds === undefined ? {} : { pendingBuilds: first.pendingBuilds }),
          message: t('panels.market.batchPartial', {
            failed: String(failures.length),
            total: String(ids.length),
          }),
          detail: failures.map((one) => one.message).join('\n'),
        });
      }
      runtime?.begin(collected, undefined);
    } else {
      const requestIds = collected.map((one) => one.requestId);
      const toastKey = toastKeyOfAction(rowOf(ids[0] ?? ''), action);
      sets.setPending({
        id: ids[0] ?? '',
        action,
        since,
        targets: ids.slice(1),
        batch: ids.length,
        requestIds,
        ...(toastKey === undefined ? {} : { toastKey }),
      });
      runtime?.begin(collected, toastTextOf(action, undefined, t, ids.length, toastKey));
    }
    onChanged({ force: true });
  };

  return Object.assign(act, { many });
}
