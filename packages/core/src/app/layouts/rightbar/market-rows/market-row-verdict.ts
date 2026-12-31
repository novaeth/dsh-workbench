import type {
  CapabilityPayload,
  MarketDecision,
  MarketLevel,
  SupplySource,
  UnitManifest,
} from '@dsh-workbench/shared';
import {
  depOnlyOutdated,
  marketBlockedOf,
  marketStatus,
  requirementsText,
  supplyNeedsOf,
} from '@dsh-workbench/shared';
import type { LatestUnavailable, ModuleUpdateBlock } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { hostLabel } from '../../host-requirement';
import type { MarketRowToken } from './market-row-state';
import { levelOfState } from './market-level';
import { decisionFieldsOf } from './market-row-finalize';
import { rowRulesOf } from './market-row-rules';
import type {
  MarketHint,
  MarketNote,
  MarketProblem,
  MarketState,
  ModuleUpdate,
} from './market-row-types';
import { updateBlockHintOf } from './market-update-verdict';

export interface MarketRowVerdictFacts {
  readonly id: string;
  readonly manifest: UnitManifest | undefined;
  readonly capability: CapabilityPayload | undefined;
  readonly capabilityRead: boolean;
  readonly refused: readonly string[];
  readonly incompatible: ModuleUpdateBlock | undefined;
  readonly installed: string | undefined;
  readonly latest: string | undefined;
  readonly declared: string | undefined;
  readonly blocked: ModuleUpdateBlock | undefined;
  readonly installedBlocked: ModuleUpdateBlock | undefined;
  readonly latestUnavailable: LatestUnavailable | undefined;
  readonly local: boolean;
  readonly onDisk: boolean;
  readonly spec: string | undefined;
  readonly registry: string | undefined;
  readonly registryManaged: boolean | undefined;
  readonly pkg: string | undefined;
  readonly market: ModuleUpdate['market'] | undefined;
  readonly versions: ModuleUpdate['versions'] | undefined;
  readonly drifted: boolean;
  readonly driftPkg: string | undefined;
  readonly updatePkg: string | undefined;
  readonly held: ReadonlySet<string>;
  readonly removeViaBundle: boolean;
}

export interface MarketRowVerdict {
  readonly state: MarketState;
  readonly stateToken: MarketRowToken | undefined;
  readonly level: MarketLevel | undefined;
  readonly note: MarketNote | undefined;
  readonly hint: MarketHint | undefined;
  readonly rowHint: MarketHint | undefined;
  readonly problem: MarketProblem | undefined;
  readonly noticeKey: string | undefined;
  readonly noticeParams: Readonly<Record<string, string>> | undefined;
  readonly dependencyIds: readonly string[];
  readonly missingCommands: readonly string[];
  readonly staleDeps: number;
  readonly moduleUpdate: ModuleUpdate | undefined;
  readonly reinstall: string | undefined;
  readonly canInstall: boolean;
  readonly canUpdate: boolean;
  readonly canUninstall: boolean;
  readonly updateFix: boolean;
  readonly updateDependency: boolean;
  readonly askAgent: boolean;
  readonly installDeps: boolean;
  readonly removeViaBundle: boolean;
  readonly onMachine: boolean;
}

function latestUnavailableNote(
  unavailable: LatestUnavailable | undefined,
): MarketNote | undefined {
  if (unavailable === 'no-registry') return { key: 'panels.market.latestNoRegistry', params: {} };
  if (unavailable === 'probe-failed') return { key: 'panels.market.latestProbeFailed', params: {} };
  return undefined;
}

function isOutdated(capability: CapabilityPayload | undefined): boolean {
  if (capability?.status === 'outdated') return true;
  return (
    capability?.needs.some((need) => need.status === 'outdated' || need.status === 'unsatisfied') === true
  );
}

function envNameOf(source: SupplySource | undefined): string {
  if (source === undefined) return '';
  if (source.kind === 'local') return source.env ?? '';
  if (source.kind === 'npm') return source.registryEnv ?? '';
  return '';
}

function stateOf(
  facts: MarketRowVerdictFacts,
  input: { readonly versionOutdated: boolean; readonly depsOnly: boolean },
  decision: MarketDecision | undefined,
): MarketState {
  if (facts.incompatible !== undefined) return 'blocked';
  if (facts.refused.length > 0) return 'unusable';
  if (!facts.capabilityRead) return 'checking';
  const capability = facts.capability;
  if (capability?.released === true) return 'missing';
  if (capability === undefined) {
    if (
      facts.onDisk &&
      (input.versionOutdated ||
        (facts.manifest !== undefined && supplyNeedsOf(facts.manifest).length === 0))
    ) {
      return 'installed';
    }
    return 'unknown';
  }
  if (decision !== undefined) {
    switch (decision.status) {
      case 'mount-failed':
        return 'broken';
      case 'unavailable':
        if (capability.status === 'unsupported') return 'unsupported';
        if (capability.status === 'outdated') return 'needs-update';
        return 'missing';
      case 'absent':
      case 'deps-mismatch':
        return 'missing';
      case 'update-available':
        return capability.status === 'outdated' ? 'outdated' : 'installed';
      case 'checking':
        return capability.status === 'unchecked' && !(facts.manifest === undefined && facts.onDisk)
          ? 'unchecked'
          : 'unknown';
      case 'installed':
      case 'deps-newer':
      case 'not-loaded':
      case 'removed':
      case 'restart-pending':
      case 'migration-pending':
      case 'cannot-tell':
        return 'installed';
    }
  }
  if (capability.status === 'failed') return 'broken';
  if (capability.status === 'unsupported') return 'unsupported';
  if (capability.status === 'missing') return 'missing';
  if (capability.status === 'outdated') {
    if (depOnlyOutdated(capability)) return input.depsOnly ? 'installed' : 'outdated';
    return 'needs-update';
  }
  if (capability.status === 'unchecked') {
    return facts.manifest === undefined && facts.onDisk ? 'unknown' : 'unchecked';
  }
  return 'installed';
}

function noteOf(
  state: MarketState,
  capability: CapabilityPayload | undefined,
  manifest: UnitManifest | undefined,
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
  if (problem.kind === 'bin') {
    return { key: 'panels.market.needBinary', params: { command: problem.name } };
  }
  if (problem.kind === 'lib') return { key: 'panels.market.needLib', params: { name: problem.name } };
  const declared = manifest?.needs?.find(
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
    const need = manifest?.needs?.find(
      (item) => item.kind === 'extension' && item.name === problem.name,
    );
    const source =
      need?.kind === 'extension' ? need.sources?.find((item) => envNameOf(item) !== '') : undefined;
    return { key: 'panels.market.needEnv', params: { env: envNameOf(source) } };
  }
  if (problem.provision === 'not-declared') {
    return { key: 'panels.market.noSourceNeed', params: { need: problem.name } };
  }
  if (problem.provision === 'malformed') return { key: 'panels.market.badSource', params: {} };
  return undefined;
}

function incompatibleNoteOf(facts: MarketRowVerdictFacts): MarketNote {
  const incompatible = facts.incompatible;
  return {
    key: 'panels.market.dshIncompatibleNote',
    params: {
      pkg: facts.pkg ?? '',
      host: hostLabel(),
      runtime: incompatible?.runtimeVersion ?? '',
      requirements: requirementsText(incompatible?.requirements) ?? '',
    },
    tone: 'alert',
    detailOnly: true,
  };
}

function incompatibleHintOf(facts: MarketRowVerdictFacts, versionOutdated: boolean): MarketHint {
  if (!versionOutdated) {
    return { key: 'panels.market.dshIncompatibleWaiting', params: { host: hostLabel() } };
  }
  const blocked = facts.blocked;
  const blockedText = blocked === undefined ? undefined : requirementsText(blocked.requirements);
  if (blocked !== undefined && blocked.kind === 'incompatible' && blockedText !== undefined) {
    return {
      key: 'panels.market.dshUpdateAlsoIncompatible',
      params: {
        latest: facts.latest ?? '',
        host: hostLabel(),
        runtime: facts.incompatible?.runtimeVersion ?? '',
        requirements: blockedText,
      },
    };
  }
  if (blocked !== undefined) return updateBlockHintOf(blocked);
  return { key: 'panels.market.dshIncompatibleHint', params: { host: hostLabel() } };
}

function unresolvedHintOf(facts: MarketRowVerdictFacts): MarketHint {
  if (facts.capability === undefined && facts.manifest === undefined) {
    return { key: 'panels.market.notMountedHint' };
  }
  return { key: 'panels.market.uncheckedHint' };
}

function builtinBrokenOf(
  capability: CapabilityPayload | undefined,
  manifest: UnitManifest | undefined,
): boolean {
  return (capability?.needs ?? []).some((need) => {
    if (need.status !== 'missing') return false;
    const declared = manifest?.needs?.find(
      (item) => item.kind === need.kind && item.name === need.name,
    );
    return (
      declared !== undefined &&
      (declared.kind === 'extension' || declared.kind === 'lib') &&
      (declared.sources ?? []).some((source) => source.kind === 'builtin')
    );
  });
}

export function rowVerdictOf(facts: MarketRowVerdictFacts): MarketRowVerdict {
  const { manifest, capability } = facts;
  const versionOutdated =
    facts.installed !== undefined &&
    facts.latest !== undefined &&
    facts.latest !== facts.installed;
  const provisionReady = capability?.needs.some((need) => need.provision === 'ready') === true;
  const installDeclared = capability?.needs.some((need) => need.provision !== undefined) === true;
  const reAdopt = capability?.released === true && !installDeclared;
  const mounted =
    capability !== undefined &&
    capability.released !== true &&
    capability.status !== 'missing' &&
    capability.status !== 'unchecked';
  const onMachine = facts.onDisk || mounted;
  const missingRoster = manifest === undefined && facts.refused.length === 0;
  const decisionCapability =
    capability ??
    (facts.capabilityRead === false ||
    (manifest !== undefined && supplyNeedsOf(manifest).length > 0)
      ? null
      : undefined);
  const blocked = marketBlockedOf(facts.blocked);
  const installedBlocked = marketBlockedOf(facts.installedBlocked);
  const decision =
    missingRoster && !versionOutdated
      ? undefined
      : marketStatus({
          unit: facts.id,
          capability: decisionCapability,
          released: capability?.released === true ? true : undefined,
          installed: facts.installed,
          latest: facts.latest,
          blocked,
          installedBlocked,
          refused: facts.refused.length > 0 ? true : undefined,
          spec: facts.spec,
          pkg: facts.pkg,
        });
  const fields = decision === undefined ? undefined : decisionFieldsOf(decision, capability);
  const displayToken = fields?.displayToken;
  const updateFix =
    facts.incompatible !== undefined
      ? versionOutdated && facts.blocked === undefined
      : fields?.updateFix === true;
  const updateDependency = fields?.updateDependency === true;
  const askAgent = fields?.askAgent === true;
  const installDeps = fields?.installDeps === true;
  const dependencyIds = fields?.dependencyIds ?? [];
  const updateOffered =
    versionOutdated || facts.drifted || (onMachine && isOutdated(capability));
  const rules = rowRulesOf({
    ...facts,
    pkg: facts.driftPkg,
    updatePkg: facts.updatePkg,
    updateOffered,
    askAgent,
  });
  const drift = rules.drift;
  const moduleUpdate = rules.moduleUpdate;
  const depsOnly =
    moduleUpdate === undefined && capability !== undefined && depOnlyOutdated(capability);
  const state = stateOf(facts, { versionOutdated, depsOnly }, decision);
  const level: MarketLevel | undefined =
    drift !== undefined
      ? drift.level
      : facts.incompatible !== undefined
        ? 'unusable'
        : decision?.level;
  const undeclared = capability?.needs.find(
    (need) =>
      need.provision === 'not-declared' && (need.kind === 'extension' || need.kind === 'lib'),
  );
  const stateToken: MarketRowToken | undefined =
    capability?.status === 'failed'
      ? 'startupFailed'
      : drift !== undefined
        ? drift.stateToken
        : capability?.released === true
          ? 'removed'
          : facts.incompatible === undefined && displayToken !== undefined
            ? displayToken
            : state === 'missing' && !facts.onDisk
              ? provisionReady === false && undeclared !== undefined
                ? 'cannotInstall'
                : 'notInstalled'
              : facts.refused.length > 0
                ? 'notLoaded'
                : undefined;
  const capabilityNote = moduleUpdate === undefined ? noteOf(state, capability, manifest) : undefined;
  const note: MarketNote | undefined =
    facts.incompatible !== undefined
      ? incompatibleNoteOf(facts)
      : facts.refused.length > 0
        ? { key: 'panels.market.moduleRefused', params: {} }
        : drift !== undefined
          ? drift.note
          : (capabilityNote ?? latestUnavailableNote(facts.latestUnavailable));
  const hint: MarketHint | undefined =
    facts.incompatible !== undefined
      ? { ...incompatibleHintOf(facts, versionOutdated), detailOnly: true }
      : askAgent && decision?.notices.includes('missing-command') === true
        ? { key: 'panels.market.noExecutableCommand' }
        : moduleUpdate?.blocked !== undefined
          ? updateBlockHintOf(moduleUpdate.blocked)
          : state === 'unknown' || state === 'unchecked'
            ? unresolvedHintOf(facts)
            : state === 'inactive'
              ? { key: 'panels.market.moduleRestartHint' }
              : undefined;
  const rowHint: MarketHint | undefined =
    facts.incompatible === undefined
      ? undefined
      : {
          key: 'panels.market.dshIncompatibleHost',
          params: { host: hostLabel() },
        };
  const problem: MarketProblem | undefined =
    capability?.status === 'failed'
      ? {
          kind: 'startup',
          ...(capability.detail === undefined ? {} : { detail: capability.detail }),
        }
      : undefined;
  const staleAll = (capability?.needs ?? []).filter(
    (need) =>
      (need.kind === 'extension' || need.kind === 'lib') &&
      need.status === 'outdated' &&
      ((need.missing?.length ?? 0) === 0 || need.latest !== undefined),
  );
  const staleDeps = staleAll.map((need) => need.name).filter((name) => !facts.held.has(name)).length;
  const missingCommands = askAgent
    ? (capability?.needs ?? []).flatMap((need) => need.missing ?? [])
    : [];
  const canInstall =
    capability?.released === true
      ? provisionReady || reAdopt
      : !depsOnly &&
        !builtinBrokenOf(capability, manifest) &&
        state !== 'installed' &&
        levelOfState(state, facts.onDisk) !== 'unusable' &&
        (provisionReady || reAdopt);
  return {
    state,
    stateToken,
    level,
    note,
    hint,
    rowHint,
    problem,
    noticeKey: fields?.noticeKey,
    noticeParams: fields?.noticeParams,
    dependencyIds,
    missingCommands,
    staleDeps,
    moduleUpdate,
    reinstall: drift?.reinstall,
    canInstall,
    canUpdate: rules.canUpdate,
    canUninstall: onMachine,
    updateFix,
    updateDependency,
    askAgent,
    installDeps,
    removeViaBundle: facts.removeViaBundle,
    onMachine,
  };
}
