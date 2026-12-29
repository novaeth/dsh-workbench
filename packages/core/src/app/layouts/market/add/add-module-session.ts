import { MIN_BUSY_MS, holdBusy } from '@dsh-workbench/shared';
import { appliedUnitsOf } from '../../rightbar/market-state/market-change';
import { reconcileRegistryChoice } from './add-module-registry-prefs';
import { marketWriteResultOf } from '../market-write-result';
import {
  registryChoiceFrom,
  registryOf,
  registryOptions,
  type RegistryChoice,
} from '../registry/registry-options';
import {
  armTimer,
  cancelTimer,
  createListeners,
  createTimerSlot,
  sameFields,
} from '@/kernel/client/store-kit';
import {
  INSPECT_TIMEOUT_MS,
  heldWizardPhase,
  installActionDone,
  inspectionSettleOf,
  installPayloadOf,
  installTaskInputOf,
  previewOf,
  removeChangeOf,
  type InspectOutcome,
} from './add-module-session-support';
import type {
  AddModuleInstallTarget,
  AddModuleProblem,
  AddModuleRetryTarget,
  AddModuleSession,
  AddModuleSessionDeps,
  AddModuleSnapshot,
  AddModulePhase,
  AddModulePreview,
} from './add-module-session-types';
import type { MarketAddTaskOutcome } from '../../rightbar/market-detail/market-add-task-types';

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
  let failure: string | null = null;
  let requestId: string | null = null;
  let latestRequestId = '';
  let removing = false;
  let cancelling = false;
  let retryingDeps = false;
  let rawPhase: AddModulePhase = 'idle';
  let visibleInspecting = false;
  let inspectingSince: number | null = null;
  const releaseTimer = createTimerSlot();
  const autoCheckTimer = createTimerSlot();
  let activeInspectCancel: (() => void) | null = null;
  let unsubscribeLedger: (() => void) | null = null;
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
    failure,
    requestId,
    removing,
    cancelling,
    retryingDeps,
    task: deps.ledger.current(),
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
    const name = preset?.name ?? currentPreview?.name;
    const t = deps.translate();
    const startedTask = deps.ledger.begin(
      installTaskInputOf({ requestId: id, spec: wanted, name, registry: targetRegistry, route, pkg, t }),
    );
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
        return;
      }
      const value = installPayloadOf(response.value);
      if (value === null) {
        deps.ledger.fail(id, { message: deps.texts().failed });
        return;
      }
      const nextOutcome: MarketAddTaskOutcome = {
        change: value.change,
        module: value.module,
        supply: value.supply,
        ...(value.plugin === undefined ? {} : { plugin: value.plugin }),
      };
      deps.ledger.settle(id, nextOutcome);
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
    preview = null;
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
    unsubscribeLedger = deps.ledger.subscribe(publish);
    publish();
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
    preview = null;
    requestId = null;
    setRawPhase('idle');
    publish();
  };

  const actionFailureOf = (reasonKey: string): string => {
    const t = deps.translate();
    return t('panels.market.failed', { reason: t(reasonKey) });
  };

  const retryDeps = (target?: AddModuleRetryTarget): void => {
    if (retryingDeps || disposed) return;
    const task = deps.ledger.current();
    const unit = target?.unit ?? task?.outcome?.module.unit;
    if (unit === undefined || unit === '') return;
    const taskId = target?.requestId ?? requestId;
    retryingDeps = true;
    if (taskId !== null) deps.ledger.actionFailure(taskId, null);
    publish();
    void deps.write({
      action: 'install',
      unit,
      ...(taskId === null ? {} : { requestId: taskId }),
      verb: 'install',
    }).then(
      (response) => {
        retryingDeps = false;
        if (!response.ok) {
          if (taskId !== null) {
            deps.ledger.actionFailure(taskId, {
              message: deps.translate()('panels.market.failed', { reason: response.message }),
              ...(response.pendingBuilds === undefined ? {} : { pendingBuilds: response.pendingBuilds }),
            });
          }
          publish();
          return;
        }
        if (!installActionDone(response.value)) {
          if (taskId !== null) deps.ledger.actionFailure(taskId, { message: deps.texts().failed });
          publish();
          return;
        }
        if (taskId !== null) deps.ledger.recoverSupply(taskId, { state: 'installed' });
        deps.dropCapabilityConclusion(unit);
        deps.onInstalled();
        publish();
      },
      () => {
        retryingDeps = false;
        if (taskId !== null) {
          deps.ledger.actionFailure(taskId, { message: actionFailureOf('panels.market.add.failureNetwork') });
        }
        publish();
      },
    );
  };

  const cancelInstall = (requestIdOverride?: string): void => {
    const taskId = requestIdOverride ?? latestRequestId;
    cancelling = true;
    deps.ledger.actionFailure(taskId, null);
    publish();
    void deps.write({
      action: 'cancel-install',
      requestId: taskId,
    }).then(
      (response) => {
        cancelling = false;
        if (!response.ok) {
          deps.ledger.actionFailure(taskId, {
            message: deps.translate()('panels.market.failed', { reason: response.message }),
          });
        }
        publish();
      },
      () => {
        cancelling = false;
        deps.ledger.actionFailure(taskId, { message: actionFailureOf('panels.market.add.failureNetwork') });
        publish();
      },
    );
  };

  const removeIt = (pkgTarget?: string): void => {
    const task = deps.ledger.current();
    const pkg = pkgTarget ?? task?.outcome?.module.pkg;
    if (pkg === undefined) return;
    const taskId = requestId ?? task?.requestId ?? null;
    removing = true;
    if (taskId !== null) deps.ledger.actionFailure(taskId, null);
    publish();
    void deps.write({
      action: 'remove-bundle',
      name: pkg,
      requestId: deps.newRequestId(),
      verb: 'remove',
    }).then((result) => {
      removing = false;
      if (!result.ok) {
        if (taskId !== null) deps.ledger.actionFailure(taskId, { message: result.message });
        publish();
        return;
      }
      const change = removeChangeOf(result.value);
      const applied = change !== null && marketWriteResultOf(change).effective;
      if (!applied) {
        if (taskId !== null) {
          deps.ledger.actionFailure(taskId, {
            message: change?.errorDetail ?? change?.errorCode ?? deps.texts().failed,
          });
        }
        publish();
        return;
      }
      publish();
      deps.onInstalled('removed');
    }, () => {
      removing = false;
      if (taskId !== null) {
        deps.ledger.actionFailure(taskId, { message: actionFailureOf('panels.market.add.failureNetwork') });
      }
      publish();
    });
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    generation += 1;
    unsubscribeLedger?.();
    unsubscribeLedger = null;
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
    retryDeps,
    removeIt,
  };
}
