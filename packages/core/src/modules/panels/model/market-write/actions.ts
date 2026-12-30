import type { ProvisionAction } from '@dsh-workbench/shared/host-internal/base';
import type { ProvisionRequest } from '@dsh-workbench/shared/host-internal/supply';
import type { BundleCancellation, BundleChange } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { InstalledModule } from '@dsh-workbench/shared/host-internal/adapters';
import type { SharedDependency } from '../market-transaction/market-dependency';
import type { BundleSupply, MarketEntry } from '../market-transaction/market-types';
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

const ID_OPTIONS = { form: 'id-options' } as const;
const SELF_UPDATE_OPTIONS = { form: 'id-options', context: 'selfUpdate' } as const;
const FALLBACK_PKG_OPTIONS = { form: 'id-options', context: 'fallbackPkg' } as const;
const OPTIONS_ONLY = { form: 'options' } as const;
const NO_JOURNAL = { form: 'none' } as const;

function moduleBinding<const A extends 'install' | 'update'>(
  action: A,
): MarketWriteBinding & { readonly method: A } {
  return {
    method: action,
    journal: ID_OPTIONS,
    async dispatch(market: MarketWriter, request: ProvisionRequest): Promise<ProvisionResult> {
      const module = await market[action](request.unit ?? '', supplyOptionsOf(request));
      return { ok: true, action, module };
    },
  };
}

function bundleBinding<
  const A extends 'install-bundle' | 'install-version',
  const M extends 'installBundle' | 'replaceBundle',
>(action: A, method: M): MarketWriteBinding & { readonly method: M } {
  return {
    method,
    journal: ID_OPTIONS,
    async dispatch(market: MarketWriter, request: ProvisionRequest): Promise<ProvisionResult> {
      const base = installOptionsOf(request);
      const options = action === 'install-bundle' ? { ...base, quiet: true } : base;
      const outcome = await market[method](request.spec ?? '', options);
      return { ok: true, action, ...outcome };
    },
  };
}

type MarketWriteDispatch = MarketWriteBinding['dispatch'];

function idBinding<const M extends MarketWriteMethod>(
  method: M,
  dispatch: MarketWriteDispatch,
): MarketWriteBinding & { readonly method: M } {
  return { method, journal: ID_OPTIONS, dispatch };
}

function journaledBinding<const M extends MarketWriteMethod>(
  method: M,
  journal: MarketWriteJournal,
  dispatch: MarketWriteDispatch,
): MarketWriteBinding & { readonly method: M } {
  return { method, journal, dispatch };
}

async function uninstallDispatch(
  market: MarketWriter,
  request: ProvisionRequest,
): Promise<ProvisionResult> {
  const { entry, keptFor, change } = await market.uninstall(request.unit ?? '', supplyOptionsOf(request));
  return {
    ok: true,
    action: 'uninstall',
    module: entry,
    keptFor,
    ...(change === undefined ? {} : { change }),
  };
}

const removeBundleDispatch: MarketWriteDispatch = async (market, request) => {
  const { change, keptFor } = await market.removeBundle(request.name ?? '', supplyOptionsOf(request));
  return { ok: true, action: 'remove-bundle', change, keptFor };
};

const updateBundleDispatch: MarketWriteDispatch = async (market, request) => {
  const result = await market.updateBundle(request.unit ?? '', supplyOptionsOf(request));
  if (result.kind === 'bundle') return { ok: true, action: 'update-bundle', ...result.outcome };
  return {
    ok: true,
    action: 'update',
    module: result.entry ?? (await market.update(request.unit ?? '', supplyOptionsOf(request, 'update'))),
  };
};

const updateDependencyDispatch: MarketWriteDispatch = async (market, request) => {
  const shared = await market.updateDependency(request.id ?? '', supplyOptionsOf(request));
  return { ok: true, action: 'update-dependency', shared };
};

const cancelInstallDispatch: MarketWriteDispatch = async (market, request) => ({
  ok: true,
  action: 'cancel-install',
  cancellation: await market.cancelInstall(request.requestId ?? ''),
});

async function updatePluginDispatch(
  market: MarketWriter,
  request: ProvisionRequest,
): Promise<ProvisionResult> {
  await market.updatePlugin(request.name ?? '', supplyOptionsOf(request));
  return { ok: true, action: 'update-plugin' };
}

const migrateWorkbenchDispatch: MarketWriteDispatch = async (market, request) => ({
  ok: true,
  action: 'migrate-workbench',
  ...(await market.migrateWorkbench(supplyOptionsOf(request))),
});

const updateWorkbenchDispatch: MarketWriteDispatch = async (market, request) => {
  const outcome = await market.updateWorkbench(request.name ?? '', supplyOptionsOf(request));
  return { ok: true, action: 'update-workbench', change: outcome.change };
};

const uninstallPluginDispatch: MarketWriteDispatch = async (market, request) => {
  const outcome = await market.uninstallPlugin(request.name ?? '', supplyOptionsOf(request));
  return {
    ok: true,
    action: 'uninstall-plugin',
    removed: outcome.removed,
    ...(outcome.kept === undefined ? {} : { kept: outcome.kept }),
  };
};

async function dismissFollowupDispatch(
  market: MarketWriter,
  request: ProvisionRequest,
): Promise<ProvisionResult> {
  await market.dismissFollowUp(request.id ?? '', supplyOptionsOf(request));
  return { ok: true, action: 'dismiss-followup' };
}

export const MARKET_WRITE_BINDINGS = {
  install: moduleBinding('install'),
  update: moduleBinding('update'),
  uninstall: idBinding('uninstall', uninstallDispatch),
  'install-bundle': bundleBinding('install-bundle', 'installBundle'),
  'install-version': bundleBinding('install-version', 'replaceBundle'),
  'update-bundle': idBinding('updateBundle', updateBundleDispatch),
  'remove-bundle': journaledBinding('removeBundle', FALLBACK_PKG_OPTIONS, removeBundleDispatch),
  'cancel-install': journaledBinding('cancelInstall', NO_JOURNAL, cancelInstallDispatch),
  'update-dependency': idBinding('updateDependency', updateDependencyDispatch),
  'update-plugin': idBinding('updatePlugin', updatePluginDispatch),
  'uninstall-plugin': idBinding('uninstallPlugin', uninstallPluginDispatch),
  'update-workbench': journaledBinding('updateWorkbench', SELF_UPDATE_OPTIONS, updateWorkbenchDispatch),
  'migrate-workbench': journaledBinding('migrateWorkbench', OPTIONS_ONLY, migrateWorkbenchDispatch),
  'dismiss-followup': idBinding('dismissFollowUp', dismissFollowupDispatch),
} as const satisfies { readonly [A in ProvisionAction]: MarketWriteBinding };

type BoundWriteMethod = (typeof MARKET_WRITE_BINDINGS)[ProvisionAction]['method'];

type UnboundWriteMethod = Exclude<MarketWriteMethod, BoundWriteMethod>;

const ALL_WRITE_METHODS_BOUND: UnboundWriteMethod extends never ? true : never = true;
void ALL_WRITE_METHODS_BOUND;
