import type { ProvisionAction, ProvisionRequest } from '@dsh-workbench/shared/host';
import type { BundleCancellation, BundleChange } from '@/kernel/contract/bundle-install';
import type { InstalledModule } from '@dsh-workbench/shared/host';
import type { SharedDependency } from '../market-install/market-dependency';
import type { BundleSupply, MarketEntry } from '../market-update/market-types';
import type { PluginKept } from '../publish/plugin-actions';
import {
  marketWriteIntentOf,
  type MarketWriteBundleOptions,
  type MarketWriteIntent,
  type MarketWriteSupplyOptions,
  type MarketWriter,
} from './intent';

export type ProvisionResult =
  | {
      readonly ok: true;
      readonly action: 'install' | 'update' | 'uninstall';
      readonly module: MarketEntry;
      readonly keptFor?: readonly string[];
      readonly change?: BundleChange;
    }
  | {
      readonly ok: true;
      readonly action: 'update-dependency';
      readonly shared: readonly SharedDependency[];
    }
  | {
      readonly ok: true;
      readonly action: 'install-bundle' | 'install-version' | 'update-bundle';
      readonly change: BundleChange;
      readonly module: InstalledModule;
      readonly supply: BundleSupply;
      readonly restored?: string;
    }
  | {
      readonly ok: true;
      readonly action: 'remove-bundle';
      readonly change: BundleChange;
      readonly keptFor: readonly string[];
    }
  | {
      readonly ok: true;
      readonly action: 'cancel-install';
      readonly cancellation: BundleCancellation | null;
    }
  | {
      readonly ok: true;
      readonly action: 'update-plugin';
    }
  | {
      readonly ok: true;
      readonly action: 'update-workbench';
      readonly change: BundleChange;
    }
  | {
      readonly ok: true;
      readonly action: 'migrate-workbench';
      readonly added: number;
      readonly files: number;
    }
  | {
      readonly ok: true;
      readonly action: 'dismiss-followup';
    }
  | {
      readonly ok: true;
      readonly action: 'uninstall-plugin';
      readonly removed: boolean;
      readonly kept?: PluginKept;
    };

function intentOfRequest(
  request: ProvisionRequest,
  action: ProvisionAction = request.action,
): MarketWriteIntent {
  return marketWriteIntentOf({
    action,
    id: request.id,
    unit: request.unit,
    spec: request.spec,
    name: request.name,
    verb: request.verb,
    requestId: request.requestId,
    label: request.label,
    origin: request.origin,
  });
}

function installOptionsOf(request: ProvisionRequest): MarketWriteBundleOptions {
  return {
    registry: request.registry,
    approvedBuilds: request.approvedBuilds,
    requestId: request.requestId,
    route: request.route,
    pkg: request.pkg,
    intent: intentOfRequest(request),
  };
}

function supplyOptionsOf(
  request: ProvisionRequest,
  action: ProvisionAction = request.action,
): MarketWriteSupplyOptions {
  return {
    ...(request.approvedBuilds === undefined ? {} : { approvedBuilds: request.approvedBuilds }),
    intent: intentOfRequest(request, action),
  };
}

export type MarketWriteMethod = Exclude<keyof MarketWriter, 'list'>;

export type MarketWriteJournal =
  | { readonly form: 'id-options'; readonly context?: 'selfUpdate' | 'fallbackPkg' }
  | { readonly form: 'options' }
  | { readonly form: 'none' };

export interface MarketWriteBinding {
  readonly method: MarketWriteMethod;
  readonly journal: MarketWriteJournal;
  readonly dispatch: (market: MarketWriter, request: ProvisionRequest) => Promise<ProvisionResult>;
}

export const MARKET_WRITE_BINDINGS = {
  install: {
    method: 'install',
    journal: { form: 'id-options' },
    async dispatch(market: MarketWriter, request: ProvisionRequest): Promise<ProvisionResult> {
      return {
        ok: true,
        action: 'install',
        module: await market.install(request.unit ?? '', supplyOptionsOf(request)),
      };
    },
  },
  update: {
    method: 'update',
    journal: { form: 'id-options' },
    async dispatch(market: MarketWriter, request: ProvisionRequest): Promise<ProvisionResult> {
      return {
        ok: true,
        action: 'update',
        module: await market.update(request.unit ?? '', supplyOptionsOf(request)),
      };
    },
  },
  uninstall: {
    method: 'uninstall',
    journal: { form: 'id-options' },
    async dispatch(market: MarketWriter, request: ProvisionRequest): Promise<ProvisionResult> {
      const { entry, keptFor, change } = await market.uninstall(request.unit ?? '', supplyOptionsOf(request));
      return {
        ok: true,
        action: 'uninstall',
        module: entry,
        keptFor,
        ...(change === undefined ? {} : { change }),
      };
    },
  },
  'install-bundle': {
    method: 'installBundle',
    journal: { form: 'id-options' },
    async dispatch(market: MarketWriter, request: ProvisionRequest): Promise<ProvisionResult> {
      const options = { ...installOptionsOf(request), quiet: true };
      const outcome = await market.installBundle(request.spec ?? '', options);
      return { ok: true, action: 'install-bundle', ...outcome };
    },
  },
  'install-version': {
    method: 'replaceBundle',
    journal: { form: 'id-options' },
    async dispatch(market: MarketWriter, request: ProvisionRequest): Promise<ProvisionResult> {
      const outcome = await market.replaceBundle(request.spec ?? '', installOptionsOf(request));
      return { ok: true, action: 'install-version', ...outcome };
    },
  },
  'update-bundle': {
    method: 'updateBundle',
    journal: { form: 'id-options' },
    async dispatch(market: MarketWriter, request: ProvisionRequest): Promise<ProvisionResult> {
      const result = await market.updateBundle(request.unit ?? '', supplyOptionsOf(request));
      if (result.kind === 'bundle') return { ok: true, action: 'update-bundle', ...result.outcome };
      return {
        ok: true,
        action: 'update',
        module: result.entry ?? (await market.update(request.unit ?? '', supplyOptionsOf(request, 'update'))),
      };
    },
  },
  'remove-bundle': {
    method: 'removeBundle',
    journal: { form: 'id-options', context: 'fallbackPkg' },
    async dispatch(market: MarketWriter, request: ProvisionRequest): Promise<ProvisionResult> {
      const { change, keptFor } = await market.removeBundle(request.name ?? '', supplyOptionsOf(request));
      return { ok: true, action: 'remove-bundle', change, keptFor };
    },
  },
  'cancel-install': {
    method: 'cancelInstall',
    journal: { form: 'none' },
    async dispatch(market: MarketWriter, request: ProvisionRequest): Promise<ProvisionResult> {
      return {
        ok: true,
        action: 'cancel-install',
        cancellation: await market.cancelInstall(request.requestId ?? ''),
      };
    },
  },
  'update-dependency': {
    method: 'updateDependency',
    journal: { form: 'id-options' },
    async dispatch(market: MarketWriter, request: ProvisionRequest): Promise<ProvisionResult> {
      const shared = await market.updateDependency(request.id ?? '', supplyOptionsOf(request));
      return { ok: true, action: 'update-dependency', shared };
    },
  },
  'update-plugin': {
    method: 'updatePlugin',
    journal: { form: 'id-options' },
    async dispatch(market: MarketWriter, request: ProvisionRequest): Promise<ProvisionResult> {
      await market.updatePlugin(request.name ?? '', supplyOptionsOf(request));
      return { ok: true, action: 'update-plugin' };
    },
  },
  'uninstall-plugin': {
    method: 'uninstallPlugin',
    journal: { form: 'id-options' },
    async dispatch(market: MarketWriter, request: ProvisionRequest): Promise<ProvisionResult> {
      const outcome = await market.uninstallPlugin(request.name ?? '', supplyOptionsOf(request));
      return {
        ok: true,
        action: 'uninstall-plugin',
        removed: outcome.removed,
        ...(outcome.kept === undefined ? {} : { kept: outcome.kept }),
      };
    },
  },
  'update-workbench': {
    method: 'updateWorkbench',
    journal: { form: 'id-options', context: 'selfUpdate' },
    async dispatch(market: MarketWriter, request: ProvisionRequest): Promise<ProvisionResult> {
      const outcome = await market.updateWorkbench(request.name ?? '', supplyOptionsOf(request));
      return { ok: true, action: 'update-workbench', change: outcome.change };
    },
  },
  'migrate-workbench': {
    method: 'migrateWorkbench',
    journal: { form: 'options' },
    async dispatch(market: MarketWriter, request: ProvisionRequest): Promise<ProvisionResult> {
      return {
        ok: true,
        action: 'migrate-workbench',
        ...(await market.migrateWorkbench(supplyOptionsOf(request))),
      };
    },
  },
  'dismiss-followup': {
    method: 'dismissFollowUp',
    journal: { form: 'id-options' },
    async dispatch(market: MarketWriter, request: ProvisionRequest): Promise<ProvisionResult> {
      await market.dismissFollowUp(request.id ?? '', supplyOptionsOf(request));
      return { ok: true, action: 'dismiss-followup' };
    },
  },
} as const satisfies { readonly [A in ProvisionAction]: MarketWriteBinding };

type BoundWriteMethod = (typeof MARKET_WRITE_BINDINGS)[ProvisionAction]['method'];

type UnboundWriteMethod = Exclude<MarketWriteMethod, BoundWriteMethod>;

const ALL_WRITE_METHODS_BOUND: UnboundWriteMethod extends never ? true : never = true;
void ALL_WRITE_METHODS_BOUND;
