import type { MarketActionVerb } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { ProvisionAction, ProvisionRequest } from '@dsh-workbench/shared/host';
import type { BundleCancellation, BundleChange } from '@/kernel/contract/bundle-install';
import type { InstalledModule } from '@dsh-workbench/shared/host';
import type { BundleSupply, MarketEntry, MarketService } from './market';
import type { BundleInstallOptions, MarketWriteMeta, SupplyInstallOptions } from '../market-update/market-types';
import type { PluginKept } from '../publish/plugin-actions';
import type { SharedDependency } from '../market-install/market-dependency';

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

function isDependency(action: ProvisionAction): action is 'update-dependency' {
  return action === 'update-dependency';
}

const DEFAULT_VERB: Readonly<Record<ProvisionAction, MarketActionVerb | undefined>> = {
  install: 'install',
  update: 'update-deps',
  uninstall: 'remove',
  'install-bundle': 'install',
  'install-version': 'update-version',
  'update-bundle': 'update',
  'remove-bundle': 'remove',
  'cancel-install': undefined,
  'update-dependency': 'update-deps',
  'update-plugin': 'update',
  'uninstall-plugin': 'remove',
  'update-workbench': 'update-workbench',
  'migrate-workbench': 'migrate-workbench',
  'dismiss-followup': 'dismiss-followup',
};

function targetOfRequest(request: ProvisionRequest): string {
  if (request.action === 'update-dependency') return `shared:${request.id ?? ''}`;
  if (request.action === 'install-bundle' || request.action === 'install-version' || request.action === 'remove-bundle') {
    return `spec:${request.spec ?? request.name ?? ''}`;
  }
  if (request.action === 'update-plugin' || request.action === 'uninstall-plugin') return `plugin:${request.name ?? ''}`;
  if (request.action === 'update-workbench' || request.action === 'migrate-workbench') return 'workbench:self';
  if (request.action === 'dismiss-followup') return `followup:${request.id ?? ''}`;
  return `unit:${request.unit ?? ''}`;
}

function metaOf(request: ProvisionRequest): MarketWriteMeta | undefined {
  const verb = request.verb ?? DEFAULT_VERB[request.action];
  if (verb === undefined || request.requestId === undefined) return undefined;
  return {
    requestId: request.requestId,
    action: request.action,
    target: targetOfRequest(request),
    verb,
    ...(request.pkg === undefined ? {} : { pkg: request.pkg }),
    ...(request.version === undefined ? {} : { version: request.version }),
    ...(request.label === undefined ? {} : { label: request.label }),
    ...(request.origin === undefined ? {} : { origin: request.origin }),
  };
}

function done<A extends ProvisionAction>(action: A): { readonly ok: true; readonly action: A } {
  return { ok: true, action };
}

function installOptionsOf(request: ProvisionRequest): BundleInstallOptions {
  const meta = metaOf(request);
  return {
    registry: request.registry,
    approvedBuilds: request.approvedBuilds,
    requestId: request.requestId,
    route: request.route,
    pkg: request.pkg,
    ...(meta === undefined ? {} : { meta }),
  };
}

function supplyOptionsOf(request: ProvisionRequest): SupplyInstallOptions {
  const meta = metaOf(request);
  return {
    ...(request.approvedBuilds === undefined ? {} : { approvedBuilds: request.approvedBuilds }),
    ...(meta === undefined ? {} : { meta }),
  };
}

export async function dispatchMarket(
  market: MarketService,
  request: ProvisionRequest,
): Promise<ProvisionResult> {
  if (isDependency(request.action)) {
    const id = request.id ?? '';
    const shared = await market.updateDependency(id, supplyOptionsOf(request));
    return { ok: true, action: request.action, shared };
  }
  if (request.action === 'install-bundle' || request.action === 'install-version') {
    const base = installOptionsOf(request);
    const options = request.action === 'install-bundle' ? { ...base, quiet: true } : base;
    const outcome =
      request.action === 'install-bundle'
        ? await market.installBundle(request.spec ?? '', options)
        : await market.replaceBundle(request.spec ?? '', options);
    return { ok: true, action: request.action, ...outcome };
  }
  if (request.action === 'update-bundle') {
    const result = await market.updateBundle(request.unit ?? '', supplyOptionsOf(request));
    if (result.kind === 'bundle') return { ok: true, action: 'update-bundle', ...result.outcome };
    return {
      ok: true,
      action: 'update',
      module: result.entry ?? (await market.update(request.unit ?? '', supplyOptionsOf(request))),
    };
  }
  if (request.action === 'remove-bundle') {
    const { change, keptFor } = await market.removeBundle(request.name ?? '', supplyOptionsOf(request));
    return { ok: true, action: 'remove-bundle', change, keptFor };
  }
  if (request.action === 'cancel-install') {
    return {
      ok: true,
      action: 'cancel-install',
      cancellation: await market.cancelInstall(request.requestId ?? ''),
    };
  }
  switch (request.action) {
    case 'migrate-workbench':
      return { ...done('migrate-workbench'), ...(await market.migrateWorkbench(supplyOptionsOf(request))) };
    case 'dismiss-followup':
      await market.dismissFollowUp(request.id ?? '', supplyOptionsOf(request));
      return done('dismiss-followup');
    case 'update-workbench': {
      const outcome = await market.updateWorkbench(request.name ?? '', supplyOptionsOf(request));
      return { ...done('update-workbench'), change: outcome.change };
    }
    case 'update-plugin':
      await market.updatePlugin(request.name ?? '', supplyOptionsOf(request));
      return done('update-plugin');
  }
  if (request.action === 'uninstall-plugin') {
    const outcome = await market.uninstallPlugin(request.name ?? '', supplyOptionsOf(request));
    return {
      ok: true,
      action: 'uninstall-plugin',
      removed: outcome.removed,
      ...(outcome.kept === undefined ? {} : { kept: outcome.kept }),
    };
  }
  const unit = request.unit ?? '';
  if (request.action === 'uninstall') {
    const { entry, keptFor, change } = await market.uninstall(unit, supplyOptionsOf(request));
    return {
      ok: true,
      action: 'uninstall',
      module: entry,
      keptFor,
      ...(change === undefined ? {} : { change }),
    };
  }
  if (request.action === 'update') {
    return { ok: true, action: 'update', module: await market.update(unit, supplyOptionsOf(request)) };
  }
  return {
    ok: true,
    action: 'install',
    module: await market.install(unit, supplyOptionsOf(request)),
  };
}
