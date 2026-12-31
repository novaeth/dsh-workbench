import { primaryBridgeIssueOf } from '@dsh-workbench/shared';
import type { Translate } from '@dsh-workbench/shared';
import type {
  PreflightGuidance,
  PreflightSnapshot,
  PreflightStep,
  PreflightStepId,
} from '@dsh-workbench/shared/host-internal/supply';

const FAILED_STEP_KEY = {
  install: 'env.stepFailed.install',
  path: 'env.stepFailed.path',
  shell: 'env.stepFailed.shell',
  host: 'env.stepFailed.host',
  retry: 'env.stepFailed.retry',
} as const;

function failedStepText(guidance: PreflightGuidance | undefined, t: Translate): string {
  return t(FAILED_STEP_KEY[guidance ?? 'install']);
}

function bridgeDetailText(step: PreflightStep, snapshot: PreflightSnapshot, t: Translate): string {
  if (step.status === 'ok') return t('env.bridge.ok');
  const issue = primaryBridgeIssueOf(snapshot.bridgeIssues ?? []);
  if (issue === undefined) return t('env.bridge.drift');
  if (issue === 'extension-incompatible') return t('env.bridge.incompatible.short');
  if (issue === 'profile' || issue === 'profile-stale') return t('env.bridge.profile');
  if (issue === 'daemon-stale') return t('env.bridge.daemonStale');
  if (issue === 'daemon') return t('env.bridge.daemon');
  if (issue === 'extension') return t('env.bridge.short');
  return t('env.bridge.notReady');
}

function cliRunningText(step: PreflightStep, t: Translate): string {
  if (step.task === 'install') return t('env.runtime.installing');
  if (step.task === 'update') return t('env.runtime.updating');
  return t('env.runtime.checking');
}

function inactiveDetailOf(step: PreflightStep, snapshot: PreflightSnapshot, t: Translate): string | undefined {
  if (step.status === 'failed') return failedStepText(snapshot.guidance, t);
  if (step.status === 'pending' || step.status === 'running') return '';
  return undefined;
}

interface StepPresentation {
  readonly label: (step: PreflightStep, host: string, t: Translate) => string;
  readonly detail: (step: PreflightStep, snapshot: PreflightSnapshot, t: Translate) => string;
}

function staticLabel(key: string): StepPresentation['label'] {
  return (_step, _host, t) => t(key);
}

function okOrOtherDetailOf(
  okKey: string,
  otherKey: string,
  paramsOf?: (step: PreflightStep) => Readonly<Record<string, string>>,
): StepPresentation['detail'] {
  return (step, snapshot, t) =>
    inactiveDetailOf(step, snapshot, t) ??
    (step.status === 'ok' ? t(okKey, paramsOf?.(step)) : t(otherKey));
}

export const STEP_PRESENTATION: Readonly<Record<PreflightStepId, StepPresentation>> = {
  toolchain: {
    label: staticLabel('env.step.toolchain'),
    detail: okOrOtherDetailOf('env.toolchain.ok', 'env.toolchain.warn'),
  },
  cli: {
    label: staticLabel('env.step.runtime'),
    detail: (step, snapshot, t) => {
      if (step.status === 'failed') return failedStepText(snapshot.guidance, t);
      if (step.status === 'pending') return '';
      if (step.status === 'running') return cliRunningText(step, t);
      return step.status === 'ok' ? t('env.runtime.ok') : t('env.runtime.warn');
    },
  },
  bridge: {
    label: staticLabel('env.step.bridge'),
    detail: (step, snapshot, t) => {
      if (step.status === 'failed') {
        return (snapshot.bridgeIssues ?? []).includes('extension-incompatible')
          ? t('env.bridge.incompatible.short')
          : failedStepText(snapshot.guidance, t);
      }
      if (step.status === 'pending' || step.status === 'running') return '';
      return bridgeDetailText(step, snapshot, t);
    },
  },
  runtime: {
    label: (step, _host, t) => step.label ?? t('env.step.adapter'),
    detail: (step, snapshot, t) => inactiveDetailOf(step, snapshot, t) ?? '',
  },
  host: {
    label: (_step, host, t) => t('env.step.hostVersion', { host }),
    detail: (step, snapshot, t) =>
      inactiveDetailOf(step, snapshot, t) ??
      (step.status === 'ok'
        ? t('env.runtime.ok')
        : snapshot.hostGap?.tier === 'older'
          ? t('env.hostVersion.older')
          : t('env.hostVersion.newer')),
  },
  diy: {
    label: staticLabel('env.step.diy'),
    detail: okOrOtherDetailOf('env.diy.ok', 'env.diy.short'),
  },
  warm: {
    label: staticLabel('env.step.warm'),
    detail: okOrOtherDetailOf('env.warm.done', 'env.warm.short', (step) => ({ n: step.detail ?? '0' })),
  },
};

export function stepLabelText(step: PreflightStep, host: string, t: Translate): string {
  return STEP_PRESENTATION[step.id].label(step, host, t);
}

export function stepDetailText(step: PreflightStep, snapshot: PreflightSnapshot, t: Translate): string {
  return STEP_PRESENTATION[step.id].detail(step, snapshot, t);
}
