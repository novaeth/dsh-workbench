import { useCallback, useEffect, useRef, useState } from 'react';
import { MIN_BUSY_MS } from '@dsh-workbench/shared';
import type { InstallFailure, Translate } from '@dsh-workbench/shared';
import {
  beginMarketAddTask,
  failMarketAddTask,
  markMarketAddTaskUnresponsive,
  settleMarketAddTask,
} from '../../rightbar/market-state/market-action-runtime';

import type {
  BundleCancellationPayload,
  BundleChange,
  BundleInspectProblem,
  BundleInstallPayload,
  BundleInspectionAccepted,
  BundleInspectionPlugin,
  BundleInstalledPlugin,
  BundleModulePayload,
  BundleRemovePayload,
  BundleSupplyPayload,
} from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { InstallRoute } from '@dsh-workbench/shared/contract/protocol/market-index';
import { readBundleInspection, readBundleRegistries } from '@/shared/hooks/data/bundle-queries';
import { dropCapabilityConclusion } from '@/shared/hooks/runtime/capability-store';
import { useHostWrite } from '@/shared/hooks/runtime/use-host-write';
import { useVisibleBusy } from '@/shared/hooks/data/use-visible-busy';
import {
  heldWizardPhase,
  previewOf,
  registryChoiceFrom,
  registryOf,
  registryOptions,
  type AddModulePhase,
  type AddModulePreview,
  type RegistryChoice,
  type RegistryOption,
} from './add-module-text';
import {
  readRegistryPrefs,
  reconcileRegistryChoice,
  writeRegistryChoice,
  writeRegistryCustom,
} from './add-module-registry-prefs';
import { appliedUnitsOf } from '../../rightbar/market-state/market-change';
import { addModuleBuildsOf } from './add-module-flow';

export type { AddModulePhase, AddModulePreview } from './add-module-text';

export interface AddModuleOutcome {
  readonly change: BundleChange;
  readonly module: BundleModulePayload;
  readonly supply: BundleSupplyPayload;
  readonly plugin?: BundleInstalledPlugin;
}

export interface AddModuleTarget {
  readonly registry?: string | undefined;
  readonly route?: InstallRoute | undefined;
  readonly pkg?: string | undefined;
}

export interface AddModuleInstallTarget extends AddModuleTarget {
  readonly spec: string;
}

export interface AddModulePreset extends AddModuleTarget {
  readonly spec: string;
  readonly name?: string | undefined;
  readonly version?: string | undefined;
  readonly description?: string | undefined;
  readonly autoInstall?: boolean | undefined;
}

export interface AddModuleProblem {
  readonly problem: BundleInspectProblem;
  readonly reason: string;
}

export interface AddModuleState {
  readonly spec: string;
  readonly choice: RegistryChoice;
  readonly custom: string;
  readonly registryOpen: boolean;
  readonly guideOpen: boolean;
  readonly phase: AddModulePhase;
  readonly choices: readonly RegistryOption[];
  readonly problem: AddModuleProblem | null;
  readonly preview: AddModulePreview | null;
  readonly outcome: AddModuleOutcome | null;
  readonly failure: string | null;
  readonly installFailure: InstallFailure | null;
  readonly requestId: string | null;
  readonly removing: boolean;
  readonly cancelling: boolean;
  readonly builds: readonly string[];
  readonly failureBuilds: readonly string[];
  setSpec(value: string): void;
  setChoice(choice: RegistryChoice): void;
  setCustom(value: string): void;
  toggleRegistry(): void;
  closeRegistry(): void;
  toggleGuide(): void;
  check(): void;
  edit(): void;
  install(builds?: readonly string[], target?: AddModuleInstallTarget): void;
  cancelInstall(requestId?: string): void;
  removeIt(pkg?: string): void;
}

function newRequestId(): string {
  return crypto.randomUUID();
}

export const INSPECT_TIMEOUT_MS = 20_000;

export type InspectOutcome =
  | { readonly kind: 'accepted'; readonly inspection: BundleInspectionAccepted | BundleInspectionPlugin }
  | { readonly kind: 'refused'; readonly problem: BundleInspectProblem; readonly reason: string }
  | { readonly kind: 'failed'; readonly message: string }
  | { readonly kind: 'timeout' };

export type InspectionSettle =
  | { readonly kind: 'failure'; readonly message: string }
  | { readonly kind: 'problem'; readonly problem: AddModuleProblem }
  | { readonly kind: 'inspection'; readonly inspection: BundleInspectionAccepted | BundleInspectionPlugin };

export function inspectionSettleOf(outcome: InspectOutcome, timeoutText: string): InspectionSettle {
  if (outcome.kind === 'timeout') return { kind: 'failure', message: timeoutText };
  if (outcome.kind === 'failed') return { kind: 'failure', message: outcome.message };
  if (outcome.kind === 'refused') {
    return { kind: 'problem', problem: { problem: outcome.problem, reason: outcome.reason } };
  }
  return { kind: 'inspection', inspection: outcome.inspection };
}

export function inspectBundle(spec: string, registry: string | undefined): Promise<InspectOutcome> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve({ kind: 'timeout' });
    }, INSPECT_TIMEOUT_MS);
    const settle = (outcome: InspectOutcome): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(outcome);
    };
    readBundleInspection(spec, registry).then(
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
      () => settle({ kind: 'timeout' }),
    );
  });
}

export function useAddModule(options: {
  readonly t: Translate;
  readonly onInstalled: (kind?: 'installed' | 'removed') => void;
  readonly failedText: string;
  readonly inspectTimeoutText: string;
  readonly preset?: AddModulePreset | undefined;
}): AddModuleState {
  const { t, onInstalled, failedText, inspectTimeoutText, preset } = options;
  const [prefs] = useState(readRegistryPrefs);
  const presetChoice = registryChoiceFrom(preset?.registry);
  const [spec, setSpec] = useState(preset?.spec ?? '');
  const [choice, setChoice] = useState<RegistryChoice>(presetChoice ?? prefs.choice);
  const [custom, setCustom] = useState(preset?.registry ?? prefs.custom);
  const [registryOpen, setRegistryOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [phase, setPhase] = useState<AddModulePhase>('idle');
  const [choices, setChoices] = useState<readonly RegistryOption[]>(() => registryOptions(null));
  const [problem, setProblem] = useState<AddModuleProblem | null>(null);
  const [preview, setPreview] = useState<AddModulePreview | null>(null);
  const [outcome, setOutcome] = useState<AddModuleOutcome | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [installFailure, setInstallFailure] = useState<InstallFailure | null>(null);
  const [failureBuilds, setFailureBuilds] = useState<readonly string[]>([]);
  const [requestId, setRequestId] = useState<string | null>(null);
  const generationRef = useRef(0);
  const requestIdRef = useRef('');
  const { busy: classifying } = useVisibleBusy(phase === 'inspecting', MIN_BUSY_MS);

  const write = useHostWrite<BundleInstallPayload>({ channel: 'provision', networkText: failedText });
  const cancel = useHostWrite<BundleCancellationPayload>({ channel: 'provision', networkText: failedText });
  const remove = useHostWrite<BundleRemovePayload>({ channel: 'provision', networkText: failedText });

  useEffect(() => {
    let alive = true;
    void readBundleRegistries().then((response) => {
      if (!alive) return;
      const options = registryOptions(response.ok ? response.registries : null);
      setChoices(options);
      setChoice((previous) => reconcileRegistryChoice(previous, options));
    });
    return () => {
      alive = false;
    };
  }, []);

  const registry = registryOf(choice, custom);

  const install = useCallback(
    (approvedBuilds: readonly string[] = [], target?: AddModuleInstallTarget): void => {
      const wanted = (target?.spec ?? spec).trim();
      if (wanted === '') return;
      const targetRegistry = target?.registry ?? registry;
      const route = target?.route ?? preset?.route;
      const pkg = target?.pkg ?? preset?.pkg;
      const id = newRequestId();
      requestIdRef.current = id;
      setRequestId(id);
      setFailure(null);
      setInstallFailure(null);
      setFailureBuilds([]);
      const name = preset?.name ?? preview?.name;
      const started = beginMarketAddTask({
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
      if (!started) return;
      void write
        .send({
          action: 'install-bundle',
          spec: wanted,
          ...(targetRegistry === undefined ? {} : { registry: targetRegistry }),
          requestId: id,
          verb: 'install',
          ...(route === undefined ? {} : { route }),
          ...(pkg === undefined ? {} : { pkg }),
          ...(name === undefined ? {} : { label: name }),
          ...(approvedBuilds.length === 0 ? {} : { approvedBuilds: [...approvedBuilds] }),
        })
        .then((response) => {
          if (!response.ok) {
            if (response.origin === 'transport') {
              markMarketAddTaskUnresponsive(id);
              return;
            }
            failMarketAddTask(id, {
              message: t('panels.market.failed', { reason: response.message }),
              ...(response.detail === undefined ? {} : { detail: response.detail }),
              ...(response.failure === undefined ? {} : { installFailure: response.failure }),
              ...(response.pendingBuilds === undefined ? {} : { pendingBuilds: response.pendingBuilds }),
            });
            setFailureBuilds(response.pendingBuilds ?? []);
            return;
          }
          const value = response.value;
          const change = value.change;
          if (change === undefined || value.module === undefined || value.supply === undefined) {
            failMarketAddTask(id, { message: failedText });
            setFailureBuilds([]);
            return;
          }
          settleMarketAddTask(id, {
            change,
            module: value.module,
            supply: value.supply,
            ...(value.plugin === undefined ? {} : { plugin: value.plugin }),
          });
          const applied = appliedUnitsOf(value);
          for (const unit of applied) dropCapabilityConclusion(unit);
          if (change.application === 'applied' || change.application === 'restart-required') {
            onInstalled();
          }
        });
    },
    [spec, registry, write, onInstalled, preset, preview, failedText, t],
  );

  const check = useCallback((): void => {
    const wanted = spec.trim();
    if (wanted === '') return;
    const mine = generationRef.current + 1;
    generationRef.current = mine;
    setProblem(null);
    setFailure(null);
    setInstallFailure(null);
    setFailureBuilds([]);
    setPreview(null);
    setOutcome(null);
    setRequestId(null);
    setRegistryOpen(false);
    setPhase('inspecting');
    void inspectBundle(wanted, registry).then((outcome) => {
      if (generationRef.current !== mine) return;
      const settle = inspectionSettleOf(outcome, inspectTimeoutText);
      if (settle.kind === 'failure') {
        setFailure(settle.message);
        setPhase('idle');
        return;
      }
      if (settle.kind === 'problem') {
        setProblem(settle.problem);
        setPhase('idle');
        return;
      }
      setPreview(previewOf(settle.inspection, wanted, preset));
      if (preset?.autoInstall === true) {
        install();
        return;
      }
      setPhase('preview');
    });
  }, [spec, registry, preset, install, inspectTimeoutText]);

  const autoChecked = useRef(false);

  useEffect(() => {
    if (preset === undefined || autoChecked.current) return;
    if (spec.trim() === '') return;
    autoChecked.current = true;
    const id = setTimeout(check, 0);
    return () => {
      clearTimeout(id);
    };
  }, [preset, spec, check]);


  const [cancelling, setCancelling] = useState(false);

  const cancelInstall = useCallback(
    (requestIdOverride?: string): void => {
      setCancelling(true);
      void cancel
        .send({ action: 'cancel-install', requestId: requestIdOverride ?? requestIdRef.current })
        .finally(() => setCancelling(false));
    },
    [cancel],
  );

  const [removing, setRemoving] = useState(false);

  const removeIt = useCallback(
    (pkgTarget?: string): void => {
      const pkg = pkgTarget ?? outcome?.module.pkg;
      if (pkg === undefined) return;
    setRemoving(true);
    setFailure(null);
    void remove
      .send({ action: 'remove-bundle', name: pkg, requestId: newRequestId(), verb: 'remove' })
      .then((result) => {
      setRemoving(false);
      if (!result.ok) {
        setFailure(result.message);
        return;
      }
      const change = result.value?.change;
      const applied = change?.application === 'applied' || change?.application === 'restart-required';
      if (!applied) {
        setFailure(change?.errorDetail ?? change?.errorCode ?? failedText);
        return;
      }
      onInstalled('removed');
    });
  }, [outcome, remove, onInstalled, failedText]);

  const edit = useCallback((): void => {
    generationRef.current += 1;
    setProblem(null);
    setFailure(null);
    setInstallFailure(null);
    setFailureBuilds([]);
    setPreview(null);
    setPhase('idle');
  }, []);

  const choose = useCallback((next: RegistryChoice): void => {
    setChoice(next);
    writeRegistryChoice(next);
  }, []);

  const chooseCustom = useCallback((value: string): void => {
    setCustom(value);
    writeRegistryCustom(value);
  }, []);

  return {
    spec,
    choice,
    custom,
    registryOpen,
    guideOpen,
    phase: heldWizardPhase(phase, classifying),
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
    setSpec,
    setChoice: choose,
    setCustom: chooseCustom,
    toggleRegistry: useCallback(() => setRegistryOpen((value) => !value), []),
    closeRegistry: useCallback(() => setRegistryOpen(false), []),
    toggleGuide: useCallback(() => setGuideOpen((value) => !value), []),
    check,
    edit,
    install,
    cancelInstall,
    removeIt,
  };
}
