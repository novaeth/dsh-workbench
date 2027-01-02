import { gitAddressOf, marketSpecPath } from '@dsh-workbench/shared';
import type { Translate } from '@dsh-workbench/shared';
import type {
  BundleChange,
  BundleInspectionAccepted,
  BundleInspectionPayload,
  BundleInspectionPlugin,
  BundleInstallPayload,
  BundleSpecKind,
} from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { InstallRoute } from '@dsh-workbench/shared/contract/protocol/market-index';
import type { MarketAddTaskInput } from '../market-detail/market-add-task-types';
import { addTaskTextsOf } from '../market-state/market-action-text';
import type { ReadOutcome } from '@/shared/hooks/data/read-request';
import { specNameOf } from './add-module-text';
import type {
  AddModulePhase,
  AddModulePreview,
  AddModuleProblem,
  AddModuleTexts,
  PreviewFacts,
  PreviewSource,
} from './add-module-session-types';
import { looseRecordOrUndefined } from '@dsh-workbench/shared';

export const INSPECT_TIMEOUT_MS = 20_000;

export type InspectionSettle =
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'failure'; readonly message: string }
  | { readonly kind: 'problem'; readonly problem: AddModuleProblem }
  | { readonly kind: 'inspection'; readonly inspection: BundleInspectionAccepted | BundleInspectionPlugin };

export function inspectOutcomeOf(
  outcome: ReadOutcome<BundleInspectionPayload>,
  texts: Pick<AddModuleTexts, 'inspectTimeout' | 'inspectFailed'>,
): InspectionSettle {
  if (outcome.kind === 'aborted') {
    return outcome.timedOut ? { kind: 'failure', message: texts.inspectTimeout } : { kind: 'cancelled' };
  }
  if (outcome.kind === 'empty') return { kind: 'failure', message: texts.inspectFailed };
  if (outcome.kind === 'error') return { kind: 'failure', message: outcome.error.message };
  const inspection = outcome.value.inspection;
  if (inspection.status === 'refused') {
    return { kind: 'problem', problem: { problem: inspection.problem, reason: inspection.reason } };
  }
  return { kind: 'inspection', inspection };
}

export function installPayloadOf(value: unknown): BundleInstallPayload | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Readonly<Record<string, unknown>>;
  if (record['change'] === undefined || record['module'] === undefined || record['supply'] === undefined) {
    return null;
  }
  return value as BundleInstallPayload;
}

export function removeChangeOf(value: unknown): BundleChange | null {
  if (typeof value !== 'object' || value === null) return null;
  const change = (value as Readonly<Record<string, unknown>>)['change'];
  return looseRecordOrUndefined(change) === undefined ? null : (change as BundleChange);
}

export function installActionDone(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Readonly<Record<string, unknown>>;
  return record['action'] === 'install' && typeof record['module'] === 'object' && record['module'] !== null;
}

export function installTaskInputOf(input: {
  readonly requestId: string;
  readonly spec: string;
  readonly name?: string | undefined;
  readonly registry?: string | undefined;
  readonly route?: InstallRoute | undefined;
  readonly pkg?: string | undefined;
  readonly t: Translate;
}): MarketAddTaskInput {
  const { requestId, spec, name, registry, route, pkg, t } = input;
  const texts = addTaskTextsOf({ name }, t);
  return {
    requestId,
    spec,
    ...(name === undefined ? {} : { name }),
    doneText: texts.done,
    failedText: texts.failed,
    viewDoneText: texts.viewDone,
    partialText: texts.partial,
    viewPartialText: texts.viewPartial,
    ...(registry === undefined ? {} : { registry }),
    ...(route === undefined ? {} : { route }),
    ...(pkg === undefined ? {} : { pkg }),
  };
}

const COMMIT = /^[0-9a-f]{7,40}$/iu;

export function previewSourceOf(spec: string, kind: BundleSpecKind): PreviewSource {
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

export function previewOf(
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

export function heldWizardPhase(phase: AddModulePhase, classifying: boolean): AddModulePhase {
  return classifying && (phase === 'preview' || phase === 'idle') ? 'inspecting' : phase;
}
