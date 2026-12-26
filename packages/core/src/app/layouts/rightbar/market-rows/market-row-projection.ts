import type { CapabilityPayload, MarketDecision, SupplySource, UnitManifest } from '@dsh-workbench/shared';
import { depOnlyOutdated, marketBlockedOf, marketStatus, requirementsText, supplyNeedsOf } from '@dsh-workbench/shared';
import { hostLabel } from '../../host-requirement';
import { isOnMachine } from '../market-state/market-state';
import { levelOfState, noticeKeyOf } from './market-level';
import { moduleSourceFields } from './market-source-fields';
import { updateBlockHintOf } from './market-update-block';
import type {
  InstalledWorkbenchModule,
  MarketHint,
  MarketNote,
  MarketRow,
  MarketState,
  ModuleUpdate,
} from './market-row-types';

export interface CatalogRowSourceFacts {
  readonly source: 'catalog';
  readonly manifest: UnitManifest;
  readonly capabilities: Readonly<Record<string, CapabilityPayload>> | null;
  readonly entry: ModuleUpdate | undefined;
  readonly defaults: ReadonlySet<string>;
  readonly changed: Readonly<Record<string, number>>;
  readonly held: ReadonlySet<string>;
}

export interface InstalledRowSourceFacts {
  readonly source: 'installed';
  readonly module: InstalledWorkbenchModule;
  readonly manifest: UnitManifest | undefined;
  readonly capability: CapabilityPayload | undefined;
  readonly refused: readonly string[];
  readonly fallbackLabel: string | undefined;
  readonly defaults: ReadonlySet<string>;
  readonly changed: Readonly<Record<string, number>>;
}

export type MarketRowProjectionInput = CatalogRowSourceFacts | InstalledRowSourceFacts;

function noticeParamsOf(
  decision: MarketDecision | undefined,
): Readonly<Record<string, string>> | undefined {
  if (decision?.noticeParams === undefined) return undefined;
  return decision.notices[0] === 'version-needs-host'
    ? { ...decision.noticeParams, host: hostLabel() }
    : decision.noticeParams;
}

function displayKeyOf(decision: MarketDecision | undefined): string | undefined {
  if (decision?.status === 'update-available') return 'panels.market.moduleOutdated';
  if (decision?.status === 'deps-newer') return 'panels.market.depsHaveUpdate';
  return undefined;
}

function dependencyIdsOf(capability: CapabilityPayload | undefined): readonly string[] {
  return (capability?.needs ?? [])
    .filter(
      (need) =>
        (need.status === 'outdated' || need.status === 'unsatisfied') &&
        (need.command !== undefined || need.release === true),
    )
    .map((need) => need.id);
}

function decisionFieldsOf(
  decision: MarketDecision,
  capability: CapabilityPayload | undefined,
) {
  const updateDependency = decision.fix.action === 'update-dep';
  return {
    noticeKey: noticeKeyOf(decision),
    noticeParams: noticeParamsOf(decision),
    displayKey: displayKeyOf(decision),
    updateDependency,
    dependencyIds: updateDependency ? dependencyIdsOf(capability) : [],
    updateFix: decision.fix.action === 'update' || decision.fix.action === 'update-dep',
    askAgent: decision.fix.action === 'ask-agent' && decision.status !== 'mount-failed',
    installDeps: decision.fix.action === 'install-dep',
  };
}

function moduleUpdateOf(facts: {
  readonly installed: string | undefined;
  readonly latest: string | undefined;
  readonly blocked?: ModuleUpdate['blocked'] | undefined;
  readonly market?: ModuleUpdate['market'] | undefined;
  readonly versions?: ModuleUpdate['versions'] | undefined;
  readonly pkg?: string | undefined;
  readonly spec?: string | undefined;
  readonly registry?: string | undefined;
}): ModuleUpdate | undefined {
  const { installed, latest } = facts;
  if (installed === undefined || latest === undefined || latest === installed) return undefined;
  return {
    installed,
    latest,
    ...(facts.blocked === undefined ? {} : { blocked: facts.blocked }),
    ...(facts.market === undefined ? {} : { market: facts.market }),
    ...(facts.versions === undefined ? {} : { versions: facts.versions }),
    ...(facts.pkg === undefined ? {} : { pkg: facts.pkg }),
    ...(facts.spec === undefined ? {} : { spec: facts.spec }),
    ...(facts.registry === undefined ? {} : { registry: facts.registry }),
  };
}

function driftedNoteOf(declared: string, installed: string): MarketNote {
  return {
    key: 'panels.market.configDriftedNote',
    params: { declared, installed },
    tone: 'alert',
  };
}

function latestUnavailableNote(
  unavailable: InstalledWorkbenchModule['latestUnavailable'],
): MarketNote | undefined {
  if (unavailable === 'no-registry') return { key: 'panels.market.latestNoRegistry', params: {} };
  if (unavailable === 'probe-failed') return { key: 'panels.market.latestProbeFailed', params: {} };
  return undefined;
}

function stateOf(
  capability: CapabilityPayload | undefined,
  manifest: UnitManifest,
  installed: boolean,
): MarketState {
  if (capability === undefined) {
    return installed && supplyNeedsOf(manifest).length === 0 ? 'installed' : 'unknown';
  }
  if (capability.released === true) return 'missing';
  if (capability.status === 'missing') return 'missing';
  if (capability.status === 'outdated') return depOnlyOutdated(capability) ? 'outdated' : 'needs-update';
  if (capability.status === 'unchecked') return 'unchecked';
  if (capability.status === 'unsupported') return 'unsupported';
  if (capability.status === 'failed') return 'broken';
  return 'installed';
}

function isOutdated(capability: CapabilityPayload | undefined): boolean {
  if (capability?.status === 'outdated') return true;
  return capability?.needs.some((need) => need.status === 'outdated' || need.status === 'unsatisfied') === true;
}

function envNameOf(source: SupplySource | undefined): string {
  if (source === undefined) return '';
  if (source.kind === 'local') return source.env ?? '';
  if (source.kind === 'npm') return source.registryEnv ?? '';
  return '';
}

function noteOf(
  state: MarketState,
  capability: CapabilityPayload | undefined,
  manifest: UnitManifest,
): MarketNote | undefined {
  if (
    state === 'installed' ||
    state === 'inactive' ||
    state === 'pending-restart' ||
    state === 'older-on-disk'
  ) {
    return undefined;
  }
  if (state === 'unsupported') return { key: 'panels.market.moduleRefused', params: {} };
  const problem = capability?.needs.find((need) => need.status !== 'ok');
  if (problem === undefined) return undefined;
  if (problem.kind === 'env') return { key: 'panels.market.needEnv', params: { env: problem.name } };
  if (problem.kind === 'bin') return { key: 'panels.market.needBinary', params: { command: problem.name } };
  if (problem.kind === 'lib') return { key: 'panels.market.needLib', params: { name: problem.name } };
  const declared = manifest.needs?.find(
    (item) => item.kind === problem.kind && item.name === problem.name,
  );
  const builtin =
    declared !== undefined &&
    (declared.kind === 'extension' || declared.kind === 'lib') &&
    (declared.sources ?? []).some((source) => source.kind === 'builtin');
  if (builtin && problem.status === 'missing') {
    return { key: 'panels.market.needBuiltinMissing', params: {} };
  }
  if (problem.provision === 'env-missing') {
    const need = manifest.needs?.find((item) => item.kind === 'extension' && item.name === problem.name);
    const source = need?.kind === 'extension' ? need.sources?.find((item) => envNameOf(item) !== '') : undefined;
    return { key: 'panels.market.needEnv', params: { env: envNameOf(source) } };
  }
  if (problem.provision === 'not-declared') {
    return { key: 'panels.market.noSourceNeed', params: { need: problem.name } };
  }
  if (problem.provision === 'malformed') return { key: 'panels.market.badSource', params: {} };
  return undefined;
}

function catalogRowOf(input: CatalogRowSourceFacts): MarketRow | undefined {
  const manifest = input.manifest;
  const capability = input.capabilities?.[manifest.id];
  const entry = input.entry;
  if (capability?.released === true && entry !== undefined) return undefined;
  const install = capability?.needs.some((need) => need.provision === 'ready') === true;
  const installDeclared = capability?.needs.some((need) => need.provision !== undefined) === true;
  const undeclared = capability?.needs.find(
    (need) => need.provision === 'not-declared' && (need.kind === 'extension' || need.kind === 'lib'),
  );
  const local = entry?.local === true;
  const state: MarketState =
    input.capabilities === null ? 'checking' : stateOf(capability, manifest, entry !== undefined);
  const onMachine = isOnMachine(state) || entry !== undefined;
  const reAdopt = capability?.released === true && !installDeclared;
  const drifted = entry?.declared !== undefined && entry.declared !== entry.installed;
  const driftPkg = entry?.pkg ?? entry?.market?.pkg;
  const moduleUpdate = moduleUpdateOf({
    installed: entry?.installed,
    latest: entry?.latest,
    blocked: entry?.blocked,
    market: entry?.market,
    pkg: entry?.pkg,
    spec: entry?.spec,
    registry: entry?.registry,
  });
  const staleAll = (capability?.needs ?? []).filter(
    (need) =>
      (need.kind === 'extension' || need.kind === 'lib') &&
      need.status === 'outdated' &&
      ((need.missing?.length ?? 0) === 0 || need.latest !== undefined),
  );
  const staleDeps = staleAll.map((need) => need.name).filter((name) => !input.held.has(name));
  const depsOnly =
    moduleUpdate === undefined && capability !== undefined && depOnlyOutdated(capability);
  const decisionCapability =
    capability ?? (input.capabilities === null || supplyNeedsOf(manifest).length > 0 ? null : undefined);
  const decision = marketStatus({
    unit: manifest.id,
    ...(decisionCapability === undefined ? {} : { capability: decisionCapability }),
    ...(capability?.released === true ? { released: true } : {}),
    ...(entry?.installed === undefined ? {} : { installed: entry.installed }),
    ...(entry?.latest === undefined ? {} : { latest: entry.latest }),
    ...(marketBlockedOf(entry?.blocked) === undefined ? {} : { blocked: marketBlockedOf(entry?.blocked) }),
    ...(entry?.installedBlocked === undefined
      ? {}
      : { installedBlocked: marketBlockedOf(entry.installedBlocked) }),
    ...(entry?.spec === undefined ? {} : { spec: entry.spec }),
    ...(entry?.pkg === undefined ? {} : { pkg: entry.pkg }),
  });
  const shown: MarketState = depsOnly ? 'installed' : state;
  const level = decision.level;
  const fields = decisionFieldsOf(decision, capability);
  const { noticeKey, noticeParams, displayKey, updateDependency, dependencyIds, updateFix, askAgent, installDeps } =
    fields;
  const missingCommands = askAgent
    ? (capability?.needs ?? []).flatMap((need) => need.missing ?? [])
    : [];
  const note =
    drifted && entry?.declared !== undefined
      ? driftedNoteOf(entry.declared, entry.installed)
      : noteOf(shown, capability, manifest);
  const builtinBroken = (capability?.needs ?? []).some((need) => {
    if (need.status !== 'missing') return false;
    const declared = manifest.needs?.find(
      (item) => item.kind === need.kind && item.name === need.name,
    );
    return (
      declared !== undefined &&
      (declared.kind === 'extension' || declared.kind === 'lib') &&
      (declared.sources ?? []).some((source) => source.kind === 'builtin')
    );
  });
  const hint: MarketHint | undefined =
    askAgent && decision.notices.includes('missing-command')
      ? { key: 'panels.market.noExecutableCommand' }
      : moduleUpdate?.blocked !== undefined
        ? updateBlockHintOf(moduleUpdate.blocked)
        : shown === 'unknown' || shown === 'unchecked'
          ? { key: 'panels.market.uncheckedHint' }
          : shown === 'inactive'
            ? { key: 'panels.market.moduleRestartHint' }
            : undefined;
  return {
    id: manifest.id,
    titleKey: manifest.titleKey,
    state: shown,
    level: drifted ? 'attention' : level,
    ...(displayKey === undefined ? {} : { stateKey: displayKey }),
    ...(noticeKey === undefined ? {} : { noticeKey }),
    ...(noticeParams === undefined ? {} : { noticeParams }),
    ...(updateFix ? { updateFix } : {}),
    ...(updateDependency ? { updateDependency } : {}),
    ...(dependencyIds.length === 0 ? {} : { dependencyIds }),
    ...(askAgent ? { askAgent } : {}),
    ...(installDeps ? { installDeps } : {}),
    ...(missingCommands.length === 0 ? {} : { missingCommands }),
    ...(drifted
      ? { stateKey: 'panels.market.pluginVersionMismatch' }
      : capability?.released === true
        ? { stateKey: 'panels.market.removed' }
        : entry === undefined && shown === 'missing'
          ? install === false && undeclared !== undefined
            ? { stateKey: 'panels.market.cannotInstall' }
            : { stateKey: 'panels.market.notInstalled' }
          : {}),
    canInstall:
      capability?.released === true
        ? install || reAdopt
        : !depsOnly &&
          !builtinBroken &&
          state !== 'installed' &&
          levelOfState(state, entry !== undefined) !== 'unusable' &&
          (install || reAdopt),
    canUpdate: onMachine && isOutdated(capability),
    canUninstall: entry !== undefined || isOnMachine(state),
    ...(staleDeps.length === 0 ? {} : { staleDeps: staleDeps.length }),
    ...(hint === undefined ? {} : { hint }),
    ...(entry === undefined
      ? {}
      : { version: { installed: entry.installed, ...(entry.latest === undefined ? {} : { latest: entry.latest }) } }),
    ...(moduleUpdate === undefined ? {} : { moduleUpdate }),
    ...(entry?.market === undefined ? {} : { market: entry.market }),
    ...(entry?.pkg === undefined
      ? entry?.market === undefined
        ? {}
        : { pkg: entry.market.pkg }
      : { pkg: entry.pkg }),
    ...(entry === undefined ? {} : moduleSourceFields(entry)),
    ...(entry?.market === undefined ? {} : { removeViaBundle: true }),
    ...(drifted && entry?.declared !== undefined && driftPkg !== undefined
      ? { reinstall: `${driftPkg}@${entry.declared}` }
      : {}),
    ...(moduleUpdate === undefined ? (note === undefined ? {} : { note }) : {}),
    ...(capability?.status === 'failed'
      ? {
          stateKey: 'panels.market.startupFailed',
          problem: {
            kind: 'startup' as const,
            ...(capability.detail === undefined ? {} : { detail: capability.detail }),
          },
        }
      : {}),
    ...(local ? { local: true } : {}),
    defaultShown: input.defaults.has(manifest.id),
    defaultKind: manifest.card === null ? 'background' : 'panel',
    defaultChanged: input.changed[manifest.id] ?? 0,
  };
}

function installedRowOf(input: InstalledRowSourceFacts): MarketRow | undefined {
  const module = input.module;
  const manifest = input.manifest;
  const capability = input.capability;
  if (capability?.released === true) return undefined;
  const latest = module.local === true ? undefined : module.latest;
  const outdated = latest !== undefined && latest !== module.installed;
  const blocked = outdated ? module.latestBlocked : undefined;
  const declared = module.local === true ? undefined : module.declared;
  const drifted = !outdated && declared !== undefined && declared !== module.installed;
  const loaded = manifest !== undefined;
  const refused = input.refused;
  const missingRoster = !loaded && refused.length === 0;
  const unresolved = capability === undefined ? missingRoster : capability.status === 'unchecked';
  const titleKey = manifest?.titleKey;
  const remembered = titleKey === undefined ? input.fallbackLabel : undefined;
  const incompatible = module.incompatible;
  const blockedUpdateText = blocked === undefined ? undefined : requirementsText(blocked.requirements);
  const incompatibleHint: MarketHint | undefined =
    incompatible === undefined || !outdated
      ? undefined
      : blocked !== undefined && blocked.kind === 'incompatible' && blockedUpdateText !== undefined
        ? {
            key: 'panels.market.dshUpdateAlsoIncompatible',
            params: {
              latest: latest ?? '',
              host: hostLabel(),
              runtime: incompatible.runtimeVersion ?? '',
              requirements: blockedUpdateText,
            },
          }
        : blocked !== undefined
          ? updateBlockHintOf(blocked)
          : { key: 'panels.market.dshIncompatibleHint', params: { host: hostLabel() } };
  const note: MarketNote | undefined =
    incompatible !== undefined
      ? ({
          key: 'panels.market.dshIncompatibleNote',
          params: {
            pkg: module.pkg,
            host: hostLabel(),
            runtime: incompatible.runtimeVersion ?? '',
            requirements: requirementsText(incompatible.requirements) ?? '',
          },
          tone: 'alert',
          detailOnly: true,
        } as const)
      : refused.length > 0
        ? ({ key: 'panels.market.moduleRefused', params: {} } as const)
        : drifted && declared !== undefined
          ? driftedNoteOf(declared, module.installed)
          : latestUnavailableNote(module.latestUnavailable);
  const decision =
    missingRoster && !outdated && refused.length === 0
      ? undefined
      : marketStatus({
          unit: module.unit,
          ...(module.installed === undefined ? {} : { installed: module.installed }),
          ...(latest === undefined ? {} : { latest }),
          ...(marketBlockedOf(blocked) === undefined ? {} : { blocked: marketBlockedOf(blocked) }),
          ...(module.installedBlocked === undefined
            ? {}
            : { installedBlocked: marketBlockedOf(module.installedBlocked) }),
          ...(refused.length === 0 ? {} : { refused: true }),
          ...(capability === undefined ? {} : { capability }),
          ...(module.spec === undefined ? {} : { spec: module.spec }),
          pkg: module.pkg,
        });
  const fields = decision === undefined ? undefined : decisionFieldsOf(decision, capability);
  const displayKey = fields?.displayKey;
  const updateFix =
    incompatible === undefined
      ? fields?.updateFix === true
      : outdated && blocked === undefined;
  const noticeParams = fields?.noticeParams;
  const moduleUpdate = moduleUpdateOf({
    installed: outdated ? module.installed : undefined,
    latest: outdated ? latest : undefined,
    blocked,
    market: module.market,
    versions: module.versions,
    pkg: module.pkg,
    spec: module.spec,
    registry: module.registry,
  });
  const noticeKey = fields?.noticeKey;
  return {
    id: module.unit,
    titleKey: titleKey ?? module.unit,
    ...(remembered === undefined ? {} : { label: remembered }),
    state:
      incompatible !== undefined
        ? 'blocked'
        : refused.length > 0
          ? 'unusable'
          : outdated
            ? 'installed'
            : unresolved
              ? 'unknown'
              : 'installed',
    ...(refused.length > 0 ? { stateKey: 'panels.market.notLoaded' } : {}),
    ...(displayKey === undefined || incompatible !== undefined ? {} : { stateKey: displayKey }),
    ...(incompatible !== undefined
      ? {
          rowHint: {
            key: 'panels.market.dshIncompatibleHost' as const,
            params: { host: hostLabel() },
          },
        }
      : {}),
    ...(incompatible !== undefined
      ? { level: 'unusable' as const }
      : decision === undefined
        ? {}
        : { level: decision.level }),
    ...(noticeParams === undefined ? {} : { noticeParams }),
    ...(updateFix ? { updateFix } : {}),
    ...(fields?.updateDependency === true ? { updateDependency: true } : {}),
    ...(fields?.updateDependency === true ? { dependencyIds: fields.dependencyIds } : {}),
    ...(fields?.installDeps === true ? { installDeps: true } : {}),
    ...(fields?.askAgent === true ? { askAgent: true } : {}),
    ...(noticeKey === undefined ? {} : { noticeKey }),
    ...(incompatible !== undefined
      ? {
          hint: {
            ...(incompatibleHint ?? {
              key: 'panels.market.dshIncompatibleWaiting' as const,
              params: { host: hostLabel() },
            }),
            detailOnly: true,
          },
        }
      : unresolved && !outdated
        ? {
            hint: {
              key:
                capability === undefined
                  ? ('panels.market.notMountedHint' as const)
                  : ('panels.market.uncheckedHint' as const),
            },
          }
        : blocked !== undefined
          ? { hint: updateBlockHintOf(blocked) }
          : {}),
    ...(note === undefined ? {} : { note }),
    ...(module.local === true ? { local: true } : {}),
    ...(drifted && declared !== undefined
      ? {
          stateKey: 'panels.market.pluginVersionMismatch',
          level: 'attention' as const,
        }
      : {}),
    pkg: module.pkg,
    ...moduleSourceFields(module),
    removeViaBundle: true,
    canInstall: decision?.fix.action === 'install',
    canUpdate: (outdated || drifted) && (blocked === undefined || blocked.kind === 'unverified'),
    canUninstall: true,
    version: { installed: module.installed, ...(latest === undefined ? {} : { latest }) },
    ...(drifted && declared !== undefined ? { reinstall: `${module.pkg}@${declared}` } : {}),
    ...(moduleUpdate === undefined ? {} : { moduleUpdate }),
    ...(module.market === undefined ? {} : { market: module.market }),
    defaultShown: input.defaults.has(module.unit),
    defaultKind: manifest?.card === null ? 'background' : 'panel',
    defaultChanged: input.changed[module.unit] ?? 0,
  };
}

export function projectMarketRow(input: MarketRowProjectionInput): MarketRow | undefined {
  return input.source === 'catalog' ? catalogRowOf(input) : installedRowOf(input);
}
