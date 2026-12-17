import type { Translate } from '@dsh-workbench/shared';
import type {
  PreflightGuidance,
  PreflightHostGap,
  PreflightSnapshot,
  PreflightStep,
  PreflightStepId,
} from '@dsh-workbench/shared/host';
import { hostLabel } from '@/app/layouts/host-requirement';

const FAILED_STEP_KEY = {
  install: 'env.stepFailed.install',
  path: 'env.stepFailed.path',
  shell: 'env.stepFailed.shell',
  host: 'env.stepFailed.host',
  retry: 'env.stepFailed.retry',
} as const;

export function failedStepText(guidance: PreflightGuidance | undefined, t: Translate): string {
  return t(FAILED_STEP_KEY[guidance ?? 'install']);
}

export interface GuidanceText {
  readonly why: string;
  readonly step: string;
}

export function guidanceTextOf(
  guidance: PreflightGuidance | undefined,
  t: Translate,
  hasCommand = true,
): GuidanceText {
  if (guidance === 'path') return { why: t('env.fix.whyPath'), step: t('env.fix.stepPath') };
  if (guidance === 'shell') return { why: t('env.fix.whyShell'), step: t('env.fix.stepShell') };
  if (guidance === 'host') return { why: t('env.fix.whyHost'), step: t('env.fix.stepHost') };
  if (guidance === 'retry') return { why: t('env.fix.whyRetry'), step: t('env.fix.stepTryAgain') };
  return { why: t('env.fix.why'), step: hasCommand ? t('env.fix.step') : t('env.fix.stepRetry') };
}

export function hostVersionWhyText(gap: PreflightHostGap, t: Translate): string {
  const params = { host: hostLabel(), runtime: gap.runtime, verified: gap.verified };
  return gap.tier === 'older' ? t('env.hostVersion.older.why', params) : t('env.hostVersion.newer.why', params);
}

export function stepLabelText(step: PreflightStep, t: Translate): string {
  const id: PreflightStepId = step.id;
  if (id === 'toolchain') return t('env.step.toolchain');
  if (id === 'runtime') return step.label ?? t('env.step.adapter');
  if (id === 'cli') return t('env.step.runtime');
  if (id === 'warm') return t('env.step.warm');
  if (id === 'diy') return t('env.step.diy');
  if (id === 'host') return t('env.step.hostVersion', { host: hostLabel() });
  return t('env.step.bridge');
}

const BRIDGE_LABEL_ORDER = [
  'extension-incompatible',
  'profile',
  'profile-stale',
  'daemon-stale',
  'daemon',
  'extension',
  'unknown',
] as const;

function bridgeDetailText(step: PreflightStep, snapshot: PreflightSnapshot, t: Translate): string {
  if (step.status === 'ok') return t('env.bridge.ok');
  const issues = snapshot.bridgeIssues ?? [];
  const issue = BRIDGE_LABEL_ORDER.find((one) => issues.includes(one));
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

export function stepDetailText(step: PreflightStep, snapshot: PreflightSnapshot, t: Translate): string {
  if (
    step.status === 'failed' &&
    step.id === 'bridge' &&
    (snapshot.bridgeIssues ?? []).includes('extension-incompatible')
  ) {
    return t('env.bridge.incompatible.short');
  }
  if (step.status === 'failed') return failedStepText(snapshot.guidance, t);
  if (step.status === 'pending') return '';
  if (step.status === 'running') return step.id === 'cli' ? cliRunningText(step, t) : '';
  if (step.id === 'toolchain') return step.status === 'ok' ? t('env.toolchain.ok') : t('env.toolchain.warn');
  if (step.id === 'cli') return step.status === 'ok' ? t('env.runtime.ok') : t('env.runtime.warn');
  if (step.id === 'bridge') return bridgeDetailText(step, snapshot, t);
  if (step.id === 'diy') return step.status === 'ok' ? t('env.diy.ok') : t('env.diy.short');
  if (step.id === 'host') {
    if (step.status === 'ok') return t('env.runtime.ok');
    return snapshot.hostGap?.tier === 'older' ? t('env.hostVersion.older') : t('env.hostVersion.newer');
  }
  if (step.id === 'warm') {
    return step.status === 'ok' ? t('env.warm.done', { n: step.detail ?? '0' }) : t('env.warm.short');
  }
  return '';
}

export function gateHintOf(snapshot: PreflightSnapshot, t: Translate): string {
  if (snapshot.phase === 'failed') return t('env.failed');
  if (snapshot.phase === 'installing') {
    const toolchain = snapshot.steps.some((step) => step.id === 'toolchain' && step.status === 'running');
    if (toolchain) return t('env.installingToolchain');
    const updating = snapshot.steps.some((step) => step.id === 'cli' && step.task === 'update');
    return updating ? t('env.updating') : t('env.installing');
  }
  if (snapshot.phase === 'ready') {
    const bridgeIssues = snapshot.bridgeIssues ?? [];
    if (bridgeIssues.length > 0) {
      return bridgeIssues.length === 1 && bridgeIssues[0] === 'extension'
        ? t('env.bridge.hold')
        : t('env.bridge.hold.other');
    }
    if (snapshot.hostGap !== undefined) return hostVersionWhyText(snapshot.hostGap, t);
    if (snapshot.diyGap !== undefined) return t('env.diy.hold');
  }
  return t('env.checking');
}
