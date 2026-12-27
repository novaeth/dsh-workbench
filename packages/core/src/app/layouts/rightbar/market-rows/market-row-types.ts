import type { BundleVersionList, LatestUnavailable, ModuleUpdateBlock } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { MarketInstalledModule } from '@dsh-workbench/shared/contract/protocol/market-index';
import type { InstallFailure, MarketBlockedSource, MarketLevel, UnitTitle } from '@dsh-workbench/shared';
import type { SelfUpdateProgress } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { ActivityFailureCode, ActivityKind } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { FailureCardExtras, FailureCardModel } from '../failure/failure-card-text';

export type SharedState =
  | 'checking'
  | 'installed'
  | 'outdated'
  | 'unsatisfied'
  | 'missing'
  | 'unchecked';

export interface InstalledWorkbenchModule {
  readonly unit: string;
  readonly pkg: string;
  readonly installed: string;
  readonly title?: UnitTitle | undefined;
  readonly latest?: string | undefined;
  readonly latestBlocked?: ModuleUpdateBlock | undefined;
  readonly installedBlocked?: ModuleUpdateBlock | undefined;
  readonly incompatible?: ModuleUpdateBlock | undefined;
  readonly latestUnavailable?: LatestUnavailable | undefined;
  readonly local?: boolean | undefined;
  readonly refused?: readonly string[] | undefined;
  readonly clientRefused?: readonly string[] | undefined;
  readonly market?: MarketInstalledModule | undefined;
  readonly versions?: BundleVersionList | undefined;
  readonly spec?: string | undefined;
  readonly declared?: string | undefined;
  readonly registry?: string | undefined;
  readonly registryManaged?: boolean | undefined;
}

export type MarketProblem =
  | { readonly kind: 'startup'; readonly detail?: string }
  | { readonly kind: 'workbench-broken'; readonly command?: string }
  | { readonly kind: 'reinstall'; readonly detail?: string }
  | { readonly kind: 'self-update'; readonly detail?: string }
  | { readonly kind: 'drift'; readonly declared: string; readonly installed: string };

export interface MarketFailure {
  readonly id: string;
  readonly message: string;
  readonly kind?: ActivityKind;
  readonly target?: string;
  readonly command?: string;
  readonly exitCode?: number | null;
  readonly requestId?: string;
  readonly code?: ActivityFailureCode;
  readonly restored?: string;
  readonly onRetry?: (() => void) | undefined;
  readonly failure?: InstallFailure;
  readonly card?: FailureCardModel & FailureCardExtras;
  readonly action?: MarketRowAction;
  readonly detail?: string;
  readonly retry?: MarketRowAction;
  readonly pendingBuilds?: readonly string[];
}

export type MarketRowAction =
  | 'install'
  | 'update'
  | 'update-bundle'
  | 'install-version'
  | 'remove-bundle'
  | 'uninstall'
  | 'update-dependency'
  | 'update-plugin'
  | 'uninstall-plugin'
  | 'update-workbench'
  | 'migrate-workbench'
  | 'dismiss-followup'
  | 'ask-agent';

export type MarketState =
  | 'checking'
  | 'installed'
  | 'inactive'
  | 'unusable'
  | 'broken'
  | 'unsupported'
  | 'outdated'
  | 'needs-update'
  | 'older-on-disk'
  | 'pending-restart'
  | 'pending-followup'
  | 'missing'
  | 'unchecked'
  | 'unknown'
  | 'blocked';

export interface MarketNote {
  readonly key:
    | 'panels.market.needEnv'
    | 'panels.market.noSource'
    | 'panels.market.badSource'
    | 'panels.market.needBinary'
    | 'panels.market.needLib'
    | 'panels.market.needBuiltinMissing'
    | 'panels.market.noSourceNeed'
    | 'panels.market.moduleRefused'
    | 'panels.market.moduleRestartHint'
    | 'panels.market.pluginAlsoKnownAs'
    | 'panels.market.pluginBroken'
    | 'panels.market.latestNoRegistry'
    | 'panels.market.latestProbeFailed'
    | 'panels.market.workbenchBroken'
    | 'panels.market.workbenchBrokenNoFix'
    | 'panels.market.selfUpdatePendingRestart'
    | 'panels.market.selfUpdateRetry'
    | 'panels.market.selfUpdateNeedsHost'
    | 'panels.market.selfUpdateBusy'
    | 'panels.market.selfUpdateReinstallFailed'
    | 'panels.market.selfUpdateReinstallStopped'
    | 'panels.market.configDriftedNote'
    | 'panels.market.olderOnDiskNote'
    | 'panels.market.dshIncompatibleNote';
  readonly params: Readonly<Record<string, string>>;
  readonly tone?: 'plain' | 'alert';
  readonly detailOnly?: boolean;
}

export type MarketHintKey =
  | 'panels.market.moduleRestartHint'
  | 'panels.market.uncheckedHint'
  | 'panels.market.notMountedHint'
  | 'panels.market.migrationHint'
  | 'panels.market.updateNeedsWorkbench'
  | 'panels.market.needsHostVersion'
  | 'panels.market.updateIncompatible'
  | 'panels.market.updateUnverified'
  | 'panels.market.noExecutableCommand'
  | 'panels.market.dshIncompatibleHost'
  | 'panels.market.dshIncompatibleHint'
  | 'panels.market.dshIncompatibleWaiting'
  | 'panels.market.dshUpdateAlsoIncompatible';

export interface MarketHint {
  readonly key: MarketHintKey;
  readonly params?: Readonly<Record<string, string>>;
  readonly detailOnly?: boolean;
}

export interface ModuleUpdate {
  readonly installed: string;
  readonly latest?: string;
  readonly declared?: string;
  readonly local?: boolean;
  readonly blocked?: MarketBlockedSource;
  readonly installedBlocked?: MarketBlockedSource;
  readonly market?: MarketInstalledModule;
  readonly versions?: BundleVersionList;
  readonly pkg?: string;
  readonly spec?: string;
  readonly registry?: string;
  readonly registryManaged?: boolean;
}

export interface MarketFollowUp {
  readonly id: string;
  readonly kind: 'data-migration';
  readonly hard: boolean;
}

export type MarketRowKind = 'module' | 'plugin' | 'workbench';

export type MarketRowSignal =
  | 'unusable'
  | 'fixable'
  | 'needs-reinstall'
  | 'needs-workbench-update'
  | 'pending-restart'
  | 'pending-follow-up'
  | 'unchecked'
  | 'has-new'
  | 'removed'
  | 'handoff-only'
  | 'deps-install'
  | 'reinstall'
  | 'retry';

export interface MarketRow {
  readonly id: string;
  readonly kind?: MarketRowKind;
  readonly titleKey: string;
  readonly label?: string;
  readonly state: MarketState;
  readonly stateKey?: string;
  readonly level?: MarketLevel;
  readonly noticeKey?: string;
  readonly noticeParams?: Readonly<Record<string, string>>;
  readonly actions: readonly MarketRowAction[];
  readonly signals: readonly MarketRowSignal[];
  readonly dependencyIds?: readonly string[];
  readonly missingCommands?: readonly string[];
  readonly canCheckUpdate?: boolean;
  readonly note?: MarketNote;
  readonly hint?: MarketHint;
  readonly rowHint?: MarketHint;
  readonly version?: { readonly installed?: string; readonly latest?: string };
  readonly moduleUpdate?: ModuleUpdate;
  readonly staleDeps?: number;
  readonly market?: MarketInstalledModule;
  readonly pkg?: string;
  readonly local?: boolean;
  readonly defaultShown?: boolean;
  readonly defaultKind?: 'panel' | 'background';
  readonly defaultChanged?: number;
  readonly problem?: MarketProblem;
  readonly followUp?: MarketFollowUp;
  readonly spec?: string;
  readonly registry?: string;
  readonly registryManaged?: boolean;
  readonly reinstall?: string;
  readonly installedAt?: string;
  readonly runtimeProblem?:
    | { readonly label: string; readonly need: string; readonly have: string }
    | undefined;
  readonly selfUpdateProgress?: (SelfUpdateProgress & { readonly slow?: true }) | undefined;
}
