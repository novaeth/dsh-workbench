import { MIN_BUSY_MS, gitAddressOf, holdBusy, marketSpecPath } from '@dsh-workbench/shared';
import type { InstallFailure } from '@dsh-workbench/shared';
import type {
  BundleInspectionAccepted,
  BundleInspectionPlugin,
  BundleSpecKind,
} from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { appliedUnitsOf } from '../../rightbar/market-state/market-change';
import { addModuleBuildsOf } from './add-module-flow';
import { reconcileRegistryChoice } from './add-module-registry-prefs';
import { marketWriteResultOf } from '../market-write-result';
import {
  registryChoiceFrom,
  registryOf,
  registryOptions,
  type RegistryChoice,
} from '../registry/registry-options';
import { specNameOf } from './add-module-text';
import {
  armTimer,
  cancelTimer,
  createListeners,
  createTimerSlot,
  sameFields,
} from '@/shared/hooks/store-kit';
import {
  INSPECT_TIMEOUT_MS,
  inspectionSettleOf,
  installPayloadOf,
  removeChangeOf,
  type InspectOutcome,
} from './add-module-session-support';
import type {
  AddModuleInstallTarget,
  AddModuleOutcome,
  AddModuleProblem,
  AddModuleSession,
  AddModuleSessionDeps,
  AddModuleSnapshot,
  AddModulePhase,
  AddModulePreview,
  PreviewFacts,
  PreviewSource,
} from './add-module-session-types';

export type {
  AddModuleClock,
  AddModuleInstallTarget,
  AddModuleIntents,
  AddModuleLedger,
  AddModuleOutcome,
  AddModulePreset,
  AddModuleProblem,
  AddModuleRegistryPrefs,
  AddModuleSession,
  AddModuleSessionDeps,
  AddModuleSnapshot,
  AddModuleState,
  AddModuleTarget,
  AddModuleTexts,
} from './add-module-session-types';

const COMMIT = /^[0-9a-f]{7,40}$/iu;

function previewSourceOf(spec: string, kind: BundleSpecKind): PreviewSource {
  if (kind === 'path') return { kind: 'path', dir: spec.trim() };
  if (kind !== 'git') return { kind: 'tarball' };
  const address = gitAddressOf(spec);
  const repo =
    address === undefined
      ? spec.trim().replace(/^git\+/u, '').replace(/[?#].*$/u, '')
      : `${address.host}/${address.path.replace(/\.git$/u, '')}`;
  const hash = spec.indexOf('#');
  const ref = hash === -1 ? '' : (spec.slice(hash + 1).split('&')[0] ?? '').trim();
  const dir = marketSpecPath(spec);
  const commit = COMMIT.test(ref);
  return {
    kind: 'git',
    repo,
    ...(ref === '' ? {} : commit ? { ref: ref.slice(0, 7), refKind: 'commit' as const } : { ref, refKind: 'branch' as const }),
    ...(dir === undefined ? {} : { dir }),
  };
}

function previewOf(
  inspection: BundleInspectionAccepted | BundleInspectionPlugin,
  spec: string,
  facts: PreviewFacts = {},
): AddModulePreview {
  if (inspection.status === 'plugin') {
    return {
      kind: 'plugin',
      name: inspection.pkg,
      version: inspection.version ?? facts.version ?? '',
      description: '',
      source: { kind: 'registry', registry: inspection.registry ?? '' },
      ...(inspection.pluginName === undefined ? {} : { pluginName: inspection.pluginName }),
      origins: [],
    };
  }
  return {
    kind: 'module',
    name: inspection.name ?? facts.name ?? specNameOf(spec) ?? '',
    version: inspection.version ?? facts.version ?? '',
    description: inspection.description ?? facts.description ?? '',
    source:
      inspection.kind === 'registry'
        ? { kind: 'registry', registry: inspection.registry ?? '' }
        : previewSourceOf(spec, inspection.kind),
    origins: inspection.origins ?? [],
  };
}

function heldWizardPhase(phase: AddModulePhase, classifying: boolean): AddModulePhase {
  return classifying && (phase === 'preview' || phase === 'idle') ? 'inspecting' : phase;
}

export function createAddModuleSession(deps: AddModuleSessionDeps): AddModuleSession {
  const preset = deps.preset;
  const prefs = deps.registryPrefs.read();
  let spec = preset?.spec ?? '';
  let choice: RegistryChoice = registryChoiceFrom(preset?.registry) ?? prefs.choice;
  let custom = preset?.registry ?? prefs.custom;
  let registryOpen = false;
  let guideOpen = false;
  let choices = registryOptions(null);
  let problem: AddModuleProblem | null = null;
  let preview: AddModulePreview | null = null;
  let outcome: AddModuleOutcome | null = null;
  let failure: string | null = null;
  let installFailure: InstallFailure | null = null;
  let requestId: string | null = null;
  let latestRequestId = '';
  let removing = false;
  let cancelling = false;
  let failureBuilds: readonly string[] = [];
  let rawPhase: AddModulePhase = 'idle';
  let visibleInspecting = false;
  let inspectingSince: number | null = null;
  const releaseTimer = createTimerSlot();
  const autoCheckTimer = createTimerSlot();
  let activeInspectCancel: (() => void) | null = null;
  let generation = 0;
  let autoChecked = false;
  let started = false;
  let disposed = false;
  const listeners = createListeners();

  const snapshotNow = (): AddModuleSnapshot => ({
    spec,
    choice,
    custom,
    registryOpen,
    guideOpen,
    phase: heldWizardPhase(rawPhase, visibleInspecting),
    choices,
    problem,
    preview,
    outcome,
    failure,
    installFailure,
    requestId,
    removing,
    cancelling,
    builds: addModuleBuildsOf({ outcome, failureBuilds }),
    failureBuilds,
  });

  let snapshotValue = snapshotNow();

  const publish = (): void => {
    const next = snapshotNow();
    if (sameFields(snapshotValue, next)) return;
    snapshotValue = next;
    if (disposed) return;
    listeners.notify();
  };

  const cancelInspect = (): void => {
    activeInspectCancel?.();
    activeInspectCancel = null;
  };

  const syncInspecting = (): void => {
    if (rawPhase === 'inspecting') {
      cancelTimer(releaseTimer, deps.clock.clearTimeout);
      if (inspectingSince === null) inspectingSince = deps.clock.now();
      visibleInspecting = true;
      return;
    }
    if (inspectingSince === null) return;
    const held = holdBusy(inspectingSince, deps.clock.now(), MIN_BUSY_MS);
    inspectingSince = null;
    cancelTimer(releaseTimer, deps.clock.clearTimeout);
    if (!held.visible) {
      visibleInspecting = false;
      return;
    }
    visibleInspecting = true;
    armTimer(releaseTimer, deps.clock.setTimeout, held.releaseInMs, () => {
      if (rawPhase === 'inspecting') return;
      visibleInspecting = false;
      publish();
    });
  };

  const setRawPhase = (next: AddModulePhase): void => {
    if (rawPhase === next) return;
    rawPhase = next;
    syncInspecting();
  };

  const inspect = (wanted: string, registry: string | undefined): Promise<InspectOutcome> =>
    new Promise((resolve) => {
      let settled = false;
      let timerActive = true;
      let cancel: (() => void) | null = null;
      const clearActive = (): void => {
        if (cancel !== null && activeInspectCancel === cancel) activeInspectCancel = null;
      };
      const settle = (value: InspectOutcome): void => {
        if (settled) return;
        settled = true;
        if (timerActive) {
          timerActive = false;
          deps.clock.clearTimeout(timer);
        }
        clearActive();
        resolve(value);
      };
      const timer = deps.clock.setTimeout(() => {
        if (settled) return;
        settled = true;
        timerActive = false;
        clearActive();
        resolve({ kind: 'timeout' });
      }, INSPECT_TIMEOUT_MS);
      cancel = () => {
        if (settled) return;
        settled = true;
        if (timerActive) {
          timerActive = false;
          deps.clock.clearTimeout(timer);
        }
        clearActive();
        resolve({ kind: 'cancelled' });
      };
      activeInspectCancel = cancel;
      void deps.readInspection(wanted, registry).then(
        (response) => {
          if (!response.ok) {
            settle({ kind: 'failed', message: response.error.message });
            return;
          }
          const inspection = response.inspection;
          if (inspection.status === 'refused') {
            settle({ kind: 'refused', problem: inspection.problem, reason: inspection.reason });
            return;
          }
          settle({ kind: 'accepted', inspection });
        },
        () => settle({ kind: 'failed', message: deps.texts().inspectFailed }),
      );
    });

  const runInstall = (
    approvedBuilds: readonly string[] = [],
    target?: AddModuleInstallTarget,
    currentPreview: AddModulePreview | null = preview,
  ): void => {
    const wanted = (target?.spec ?? spec).trim();
    if (wanted === '') return;
    const targetRegistry = target?.registry ?? registryOf(choice, custom);
    const route = target?.route ?? preset?.route;
    const pkg = target?.pkg ?? preset?.pkg;
    const id = deps.newRequestId();
    latestRequestId = id;
    requestId = id;
    failure = null;
    installFailure = null;
    failureBuilds = [];
    const name = preset?.name ?? currentPreview?.name;
    const t = deps.translate();
    const startedTask = deps.ledger.begin({
      requestId: id,
      spec: wanted,
      ...(name === undefined ? {} : { name }),
      doneText:
        name === undefined
          ? t('panels.market.add.taskDoneToastNoName')
          : t('panels.market.add.taskDoneToast', { name }),
      failedText:
        name === undefined
          ? t('panels.market.add.taskFailedToastNoName')
          : t('panels.market.add.taskFailedToast', { name }),
      viewDoneText: t('panels.market.toastModuleInstalled'),
      ...(targetRegistry === undefined ? {} : { registry: targetRegistry }),
      ...(route === undefined ? {} : { route }),
      ...(pkg === undefined ? {} : { pkg }),
    });
    publish();
    if (!startedTask) return;
    void deps.write({
      action: 'install-bundle',
      spec: wanted,
      ...(targetRegistry === undefined ? {} : { registry: targetRegistry }),
      requestId: id,
      verb: 'install',
      ...(route === undefined ? {} : { route }),
      ...(pkg === undefined ? {} : { pkg }),
      ...(name === undefined ? {} : { label: name }),
      ...(approvedBuilds.length === 0 ? {} : { approvedBuilds: [...approvedBuilds] }),
    }).then((response) => {
      if (!response.ok) {
        if (response.origin === 'transport') {
          deps.ledger.unresponsive(id);
          return;
        }
        deps.ledger.fail(id, {
          message: t('panels.market.failed', { reason: response.message }),
          ...(response.detail === undefined ? {} : { detail: response.detail }),
          ...(response.failure === undefined ? {} : { installFailure: response.failure }),
          ...(response.pendingBuilds === undefined ? {} : { pendingBuilds: response.pendingBuilds }),
        });
        failureBuilds = response.pendingBuilds ?? [];
        publish();
        return;
      }
      const value = installPayloadOf(response.value);
      if (value === null) {
        deps.ledger.fail(id, { message: deps.texts().failed });
        failureBuilds = [];
        publish();
        return;
      }
      deps.ledger.settle(id, {
        change: value.change,
        module: value.module,
        supply: value.supply,
        ...(value.plugin === undefined ? {} : { plugin: value.plugin }),
      });
      for (const unit of appliedUnitsOf(value)) deps.dropCapabilityConclusion(unit);
      if (marketWriteResultOf(value.change, value.supply.state).effective) {
        deps.onInstalled();
      }
    }, () => {
      deps.ledger.unresponsive(id);
    });
  };

  const check = (): void => {
    const wanted = spec.trim();
    if (wanted === '') return;
    generation += 1;
    const mine = generation;
    cancelInspect();
    problem = null;
    failure = null;
    installFailure = null;
    failureBuilds = [];
    preview = null;
    outcome = null;
    requestId = null;
    registryOpen = false;
    setRawPhase('inspecting');
    publish();
    void inspect(wanted, registryOf(choice, custom)).then((inspectionOutcome) => {
      if (disposed || generation !== mine) return;
      const settle = inspectionSettleOf(inspectionOutcome, deps.texts().inspectTimeout);
      if (settle.kind === 'cancelled') return;
      if (settle.kind === 'failure') {
        failure = settle.message;
        setRawPhase('idle');
        publish();
        return;
      }
      if (settle.kind === 'problem') {
        problem = settle.problem;
        setRawPhase('idle');
        publish();
        return;
      }
      const nextPreview = previewOf(settle.inspection, wanted, preset);
      preview = nextPreview;
      if (preset?.autoInstall === true) {
        runInstall([], undefined, nextPreview);
        return;
      }
      setRawPhase('preview');
      publish();
    });
  };

  const maybeAutoCheck = (): void => {
    if (preset === undefined || autoChecked) return;
    if (spec.trim() === '') return;
    autoChecked = true;
    armTimer(autoCheckTimer, deps.clock.setTimeout, 0, () => {
      if (disposed) return;
      check();
    });
  };

  const start = (): void => {
    if (started || disposed) return;
    started = true;
    void deps.readRegistries().then(
      (response) => {
        if (disposed) return;
        const options = registryOptions(response.ok ? response.registries : null);
        choices = options;
        choice = reconcileRegistryChoice(choice, options);
        publish();
      },
      () => undefined,
    );
    maybeAutoCheck();
  };

  const setSpec = (value: string): void => {
    if (spec === value) return;
    spec = value;
    publish();
    maybeAutoCheck();
  };

  const setChoice = (next: RegistryChoice): void => {
    choice = next;
    deps.registryPrefs.writeChoice(next);
    publish();
  };

  const setCustom = (value: string): void => {
    custom = value;
    deps.registryPrefs.writeCustom(value);
    publish();
  };

  const toggleRegistry = (): void => {
    registryOpen = !registryOpen;
    publish();
  };

  const closeRegistry = (): void => {
    if (!registryOpen) return;
    registryOpen = false;
    publish();
  };

  const toggleGuide = (): void => {
    guideOpen = !guideOpen;
    publish();
  };

  const edit = (): void => {
    generation += 1;
    cancelInspect();
    problem = null;
    failure = null;
    installFailure = null;
    failureBuilds = [];
    preview = null;
    setRawPhase('idle');
    publish();
  };

  const actionFailureOf = (reasonKey: string): string => {
    const t = deps.translate();
    return t('panels.market.failed', { reason: t(reasonKey) });
  };

  const cancelInstall = (requestIdOverride?: string): void => {
    cancelling = true;
    failure = null;
    publish();
    void deps.write({
      action: 'cancel-install',
      requestId: requestIdOverride ?? latestRequestId,
    }).then(
      (response) => {
        cancelling = false;
        if (!response.ok) {
          failure = deps.translate()('panels.market.failed', { reason: response.message });
        }
        publish();
      },
      () => {
        cancelling = false;
        failure = actionFailureOf('panels.market.add.failureNetwork');
        publish();
      },
    );
  };

  const removeIt = (pkgTarget?: string): void => {
    const pkg = pkgTarget ?? outcome?.module.pkg;
    if (pkg === undefined) return;
    removing = true;
    failure = null;
    publish();
    void deps.write({
      action: 'remove-bundle',
      name: pkg,
      requestId: deps.newRequestId(),
      verb: 'remove',
    }).then((result) => {
      removing = false;
      if (!result.ok) {
        failure = result.message;
        publish();
        return;
      }
      const change = removeChangeOf(result.value);
      const applied = change !== null && marketWriteResultOf(change).effective;
      if (!applied) {
        failure = change?.errorDetail ?? change?.errorCode ?? deps.texts().failed;
        publish();
        return;
      }
      publish();
      deps.onInstalled('removed');
    }, () => {
      removing = false;
      failure = actionFailureOf('panels.market.add.failureNetwork');
      publish();
    });
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    generation += 1;
    cancelInspect();
    cancelTimer(releaseTimer, deps.clock.clearTimeout);
    cancelTimer(autoCheckTimer, deps.clock.clearTimeout);
  };

  return {
    snapshot: () => snapshotValue,
    subscribe: listeners.subscribe,
    start,
    dispose,
    setSpec,
    setChoice,
    setCustom,
    toggleRegistry,
    closeRegistry,
    toggleGuide,
    check,
    edit,
    install: (builds, target) => runInstall(builds, target, preview),
    cancelInstall,
    removeIt,
  };
}
