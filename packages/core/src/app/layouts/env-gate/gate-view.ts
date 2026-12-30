import { faultPromptOf, firstLineOf } from '@dsh-workbench/shared';
import type {
  PromptFacts,
  PromptProblem,
  RuntimeProfile,
  Translate,
} from '@dsh-workbench/shared';
import type {
  PreflightGuidance,
  PreflightHostGap,
  PreflightSnapshot,
  PreflightStep,
  PreflightStepId,
} from '@dsh-workbench/shared/host-internal/supply';
import { runtimeText } from '@/shared/hooks/runtime/locale-text';

export const EXTENSIONS_URL = 'chrome://extensions';
export const METHOD_MARKERS = ['①', '②', '③', '④', '⑤'];
const ISSUE_ORDER = [
  'daemon-stale',
  'daemon',
  'extension-incompatible',
  'extension',
  'profile',
  'profile-stale',
] as const;

const FAILED_STEP_KEY = {
  install: 'env.stepFailed.install',
  path: 'env.stepFailed.path',
  shell: 'env.stepFailed.shell',
  host: 'env.stepFailed.host',
  retry: 'env.stepFailed.retry',
} as const;

export type FixAction = 'retry' | 'skip' | 'wake' | 'agent';

export interface FixLink {
  readonly label: string;
  readonly href: string;
}

export interface FixStep {
  readonly text?: string;
  readonly command?: string;
  readonly link?: FixLink;
  readonly open?: 'extensions';
}

export interface FixMethod {
  readonly title?: string;
  readonly link?: FixLink;
  readonly steps: readonly FixStep[];
}

export interface FixCardData {
  readonly actions: readonly FixAction[];
  readonly title: string;
  readonly reason?: string;
  readonly facts?: readonly string[];
  readonly methods?: readonly FixMethod[];
  readonly methodHint?: string;
  readonly note?: string;
  readonly prompt?: string;
}

export type GateDeployment = 'desktop' | 'web';

export interface GateFacts {
  readonly deployment: GateDeployment;
  readonly retried: number;
  readonly host: string;
}

export interface GateViewEnv extends GateFacts {
  readonly bridgeFixes: RuntimeProfile['bridge'] | undefined;
}

export interface GateStepView {
  readonly id: PreflightStepId;
  readonly status: PreflightStep['status'];
  readonly mark: string;
  readonly label: string;
  readonly detail: string;
  readonly log: string;
  readonly expandable: boolean;
}

export interface GateCards {
  readonly failure?: FixCardData;
  readonly bridge?: FixCardData;
  readonly diy?: FixCardData;
  readonly host?: FixCardData;
}

export interface GateView {
  readonly action: 'close' | 'hold' | 'wait';
  readonly hint: string;
  readonly steps: readonly GateStepView[];
  readonly cards: GateCards;
  readonly retryTarget: string | undefined;
}

interface FallbackCard {
  readonly mode: 'fallback';
  readonly title: string;
  readonly facts: readonly string[];
  readonly hint?: string;
  readonly prompt: string;
}

interface DeterministicDiyCard {
  readonly mode: 'deterministic';
  readonly why: string;
  readonly step: string;
  readonly command?: string;
}

type DiyCard = DeterministicDiyCard | FallbackCard;

function issueOf(issues: readonly string[]): string | undefined {
  return ISSUE_ORDER.find((one) => issues.includes(one)) ?? issues[0];
}

function failedStepText(guidance: PreflightGuidance | undefined, t: Translate): string {
  return t(FAILED_STEP_KEY[guidance ?? 'install']);
}

function guidanceTextOf(
  guidance: PreflightGuidance | undefined,
  t: Translate,
  hasCommand = true,
): { readonly why: string; readonly step: string } {
  if (guidance === 'path') return { why: t('env.fix.whyPath'), step: t('env.fix.stepPath') };
  if (guidance === 'shell') return { why: t('env.fix.whyShell'), step: t('env.fix.stepShell') };
  if (guidance === 'host') return { why: t('env.fix.whyHost'), step: t('env.fix.stepHost') };
  if (guidance === 'retry') return { why: t('env.fix.whyRetry'), step: t('env.fix.stepTryAgain') };
  return { why: t('env.fix.why'), step: hasCommand ? t('env.fix.step') : t('env.fix.stepRetry') };
}

function hostVersionWhyText(gap: PreflightHostGap, host: string, t: Translate): string {
  const params = { host, runtime: gap.runtime, verified: gap.verified };
  return gap.tier === 'older' ? t('env.hostVersion.older.why', params) : t('env.hostVersion.newer.why', params);
}

function stepLabelText(step: PreflightStep, host: string, t: Translate): string {
  const id: PreflightStepId = step.id;
  if (id === 'toolchain') return t('env.step.toolchain');
  if (id === 'runtime') return step.label ?? t('env.step.adapter');
  if (id === 'cli') return t('env.step.runtime');
  if (id === 'warm') return t('env.step.warm');
  if (id === 'diy') return t('env.step.diy');
  if (id === 'host') return t('env.step.hostVersion', { host });
  return t('env.step.bridge');
}

function bridgeDetailText(step: PreflightStep, snapshot: PreflightSnapshot, t: Translate): string {
  if (step.status === 'ok') return t('env.bridge.ok');
  const issue = issueOf(snapshot.bridgeIssues ?? []);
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

function stepDetailText(step: PreflightStep, snapshot: PreflightSnapshot, t: Translate): string {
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

function gateHintOf(snapshot: PreflightSnapshot, host: string, t: Translate): string {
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
    if (snapshot.hostGap !== undefined) return hostVersionWhyText(snapshot.hostGap, host, t);
    if (snapshot.diyGap !== undefined) return t('env.diy.hold');
  }
  return t('env.checking');
}

function gateActionOf(snapshot: PreflightSnapshot): 'close' | 'hold' | 'wait' {
  if (snapshot.phase === 'failed') return 'hold';
  if (snapshot.phase !== 'ready') return 'wait';
  if ((snapshot.bridgeIssues?.length ?? 0) > 0) return 'hold';
  if (snapshot.hostGap !== undefined) return 'hold';
  return snapshot.diyGap === undefined ? 'close' : 'hold';
}

function retryTargetOf(snapshot: PreflightSnapshot): string | undefined {
  if ((snapshot.bridgeIssues?.length ?? 0) > 0) return 'bridge';
  if (snapshot.diyGap !== undefined) return 'diy';
  return snapshot.steps.find((item) => item.status === 'failed')?.id;
}

function markTextOf(step: PreflightStep): string {
  if (step.status === 'running') return '▸';
  if (step.status === 'ok') return '✓';
  if (step.status === 'warn') return '!';
  if (step.status === 'failed') return '×';
  return '-';
}

function deploymentTextOf(deployment: GateDeployment, t: Translate): string {
  return t(deployment === 'desktop' ? 'askAgent.deployment.desktop' : 'askAgent.deployment.web');
}

function hostFactsOf(snapshot: PreflightSnapshot, host: string): Pick<PromptFacts, 'host'> {
  const gap = snapshot.hostGap;
  const version = gap?.runtime ?? snapshot.hostFacts?.version;
  const verified = gap?.verified ?? snapshot.hostFacts?.verified;
  if (version === undefined || verified === undefined) return {};
  return { host: { label: host, version, verified } };
}

function evidenceFactsOf(snapshot: PreflightSnapshot): Pick<PromptFacts, 'context'> {
  const paths = snapshot.paths;
  return {
    context: {
      ...(snapshot.hostFacts?.profileDir === undefined ? {} : { configDir: snapshot.hostFacts.profileDir }),
      ...(paths === undefined ? {} : { logDir: `${paths.dshHome}/logs`, evidence: `${paths.workbenchRoot}/preflight.json` }),
    },
  };
}

function fallbackPromptOf(
  snapshot: PreflightSnapshot,
  gate: GateFacts,
  t: Translate,
  step: string,
  problem: PromptProblem,
): string {
  return faultPromptOf(
    {
      screen: t('env.title'),
      step,
      ...hostFactsOf(snapshot, gate.host),
      problem,
      context: {
        deployment: deploymentTextOf(gate.deployment, t),
        tried: gate.retried,
        ...evidenceFactsOf(snapshot).context,
      },
    },
    t,
  );
}

function diyCardOf(snapshot: PreflightSnapshot, gate: GateFacts, t: Translate): DiyCard | undefined {
  const gap = snapshot.diyGap;
  if (gap === undefined) return undefined;
  if (gap.kind === 'older-dsh') {
    const hostGap = snapshot.hostGap;
    return {
      mode: 'deterministic',
      why:
        hostGap === undefined
          ? ''
          : t('env.diy.older.why', { host: gate.host, runtime: hostGap.runtime, verified: hostGap.verified }),
      step: t('env.diy.older.step', { host: gate.host }),
      ...(gate.deployment === 'desktop' || gap.command === undefined ? {} : { command: gap.command }),
    };
  }
  const step = t('env.step.diy');
  if (gap.kind === 'no-base-mode' || gap.kind === 'preset-missing') {
    const noBase = gap.kind === 'no-base-mode';
    const vars = { host: gate.host };
    return {
      mode: 'fallback',
      title: t('askAgent.title'),
      facts: [t(noBase ? 'env.diy.noBase.why' : 'env.diy.presetMissing.why', vars)],
      hint: t(noBase ? 'env.diy.noBase.hint' : 'env.diy.presetMissing.hint', vars),
      prompt: fallbackPromptOf(snapshot, gate, t, step, { why: gap.detail }),
    };
  }
  const rows = gap.rows.join('、');
  return {
    mode: 'fallback',
    title: t('askAgent.title'),
    facts: [t('env.diy.broken.why', { rows })],
    hint: t('env.diy.broken.hint', { host: gate.host }),
    prompt: fallbackPromptOf(snapshot, gate, t, step, {
      why: gap.detail,
      ...(rows === '' ? {} : { rows }),
    }),
  };
}

function bridgeFallbackOf(snapshot: PreflightSnapshot, gate: GateFacts, t: Translate): FallbackCard | undefined {
  const issues = snapshot.bridgeIssues ?? [];
  if (!issues.includes('unknown')) return undefined;
  const step = snapshot.steps.find((item) => item.id === 'bridge');
  return {
    mode: 'fallback',
    title: t('askAgent.title'),
    facts: [t('env.bridge.unknown')],
    prompt: fallbackPromptOf(snapshot, gate, t, t('env.step.bridge'), { issue: firstLineOf(step?.detail) }),
  };
}

function runCommandSteps(command: string | undefined, t: Translate): readonly FixStep[] {
  return command === undefined ? [] : [{ text: t('env.fix.runCommand'), command }];
}

function failureFixOf(snapshot: PreflightSnapshot, t: Translate): FixCardData | undefined {
  if (snapshot.phase !== 'failed') return undefined;
  const guidance = snapshot.guidance ?? 'install';
  const failed = snapshot.steps.find((step) => step.status === 'failed' && step.command !== undefined);
  const command = guidance === 'install' ? failed?.command : undefined;
  const advice = guidanceTextOf(guidance, t, command !== undefined);
  const steps: FixStep[] = [];
  if (command === undefined) steps.push({ text: advice.step });
  else {
    steps.push({ text: t('env.fix.runCommand'), command });
    if (snapshot.failure === 'permission') steps.push({ text: t('env.fix.permission') });
    if (snapshot.failure === 'network') steps.push({ text: t('env.fix.network') });
  }
  return {
    actions: ['retry', 'skip'],
    title: t('env.fix.title'),
    reason: advice.why,
    methods: [{ steps }],
    ...(command === undefined ? {} : { note: t('env.fix.note') }),
  };
}

function extensionFixOf(
  snapshot: PreflightSnapshot,
  t: Translate,
  fixes: RuntimeProfile['bridge'] | undefined,
): FixCardData {
  const dir = snapshot.extensionDir;
  const store = fixes?.extension?.link;
  const methods: FixMethod[] = [];
  if (dir !== undefined) {
    methods.push({
      title: t('env.bridge.extension.local'),
      steps: [
        { text: t('env.fix.open'), open: 'extensions' },
        { text: t('env.bridge.extension.devMode') },
        { text: t('env.bridge.extension.loadUnpacked') },
        { text: t('env.bridge.extension.chooseDir'), command: dir },
      ],
    });
  }
  if (store !== undefined) {
    methods.push({
      link: { label: runtimeText(store.label), href: store.href },
      steps: [],
    });
  }
  if (methods.length === 0) {
    methods.push({
      steps: [
        { text: t('env.fix.open'), open: 'extensions' },
        { text: t('env.bridge.extension.enable') },
      ],
    });
  }
  return {
    actions: snapshot.canWakeBrowser === true ? ['wake', 'retry', 'skip'] : ['retry', 'skip'],
    title: t('env.fix.title'),
    reason: t('env.bridge.reason.extension'),
    methods,
    methodHint: t('env.fix.pickExtension'),
    note: t('env.fix.note'),
  };
}

function incompatibleFixOf(snapshot: PreflightSnapshot, t: Translate): FixCardData {
  const target = snapshot.extensionTarget;
  return {
    actions: ['retry', 'skip'],
    title: t('env.fix.title'),
    reason: t('env.bridge.incompatible.why'),
    methods: [
      {
        steps: [
          { text: t('env.fix.open'), open: 'extensions' },
          { text: t('env.bridge.incompatible.reload') },
          target === undefined
            ? { text: t('env.bridge.incompatible.confirmAny') }
            : { text: t('env.bridge.incompatible.confirm', { version: target }) },
        ],
      },
    ],
    note: t('env.fix.note'),
  };
}

function bridgeFixKeyOf(issue: string): string {
  if (issue === 'daemon-stale') return 'daemonStale';
  if (issue === 'profile-stale') return 'stale';
  return issue;
}

function bridgeFixOf(
  snapshot: PreflightSnapshot,
  t: Translate,
  fixes: RuntimeProfile['bridge'] | undefined,
): FixCardData | undefined {
  const issue = issueOf(snapshot.bridgeIssues ?? []);
  if (issue === undefined || issue === 'unknown') return undefined;
  if (issue === 'extension') return extensionFixOf(snapshot, t, fixes);
  if (issue === 'extension-incompatible') return incompatibleFixOf(snapshot, t);
  const step = snapshot.steps.find((one) => one.id === 'bridge');
  const steps = runCommandSteps(step?.command, t);
  const fix = fixes?.[bridgeFixKeyOf(issue)];
  return {
    actions: ['retry', 'skip'],
    title: t('env.fix.title'),
    reason: fix === undefined ? t('env.bridge.unknown') : runtimeText(fix.text),
    ...(steps.length === 0 ? {} : { methods: [{ steps }] }),
    ...(steps.length === 0 ? {} : { note: t('env.fix.note') }),
  };
}

function fallbackFixOf(card: FallbackCard): FixCardData {
  return {
    actions: ['agent', 'retry', 'skip'],
    title: card.title,
    facts: card.facts,
    ...(card.hint === undefined ? {} : { methods: [{ steps: [{ text: card.hint }] }] }),
    prompt: card.prompt,
  };
}

function diyFixOf(snapshot: PreflightSnapshot, gate: GateFacts, t: Translate): FixCardData | undefined {
  const card = diyCardOf(snapshot, gate, t);
  if (card === undefined) return undefined;
  if (card.mode === 'fallback') return fallbackFixOf(card);
  return {
    actions: ['retry', 'skip'],
    title: t('env.fix.title'),
    reason: card.why,
    methods: [{ steps: [{ text: card.step, ...(card.command === undefined ? {} : { command: card.command }) }] }],
    note: t('env.fix.note'),
  };
}

function hostFixOf(
  snapshot: PreflightSnapshot,
  t: Translate,
  deployment: GateDeployment,
  host: string,
): FixCardData | undefined {
  const gap = snapshot.hostGap;
  if (gap === undefined) return undefined;
  const steps: FixStep[] = [];
  if (gap.tier === 'older') {
    steps.push({
      text: t(deployment === 'desktop' ? 'env.hostVersion.older.stepDesktop' : 'env.hostVersion.older.step', { host }),
      ...(deployment === 'desktop' || gap.command === undefined ? {} : { command: gap.command }),
    });
  }
  steps.push({ text: t('env.hostVersion.recover', { host }) });
  steps.push({ text: t('env.hostVersion.recover.detail') });
  return {
    actions: ['skip'],
    title: t('env.fix.title'),
    reason: hostVersionWhyText(gap, host, t),
    methods: [{ steps }],
  };
}

function stepViewOf(step: PreflightStep, snapshot: PreflightSnapshot, host: string, t: Translate): GateStepView {
  const log = step.log?.length ? step.log.join('\n') : (step.detail?.trim() ?? '');
  return {
    id: step.id,
    status: step.status,
    mark: markTextOf(step),
    label: stepLabelText(step, host, t),
    detail: stepDetailText(step, snapshot, t),
    log,
    expandable: log !== '',
  };
}

type CardKey = keyof GateCards;

function cardsOf(values: Record<CardKey, FixCardData | undefined>): GateCards {
  const out: { -readonly [K in keyof GateCards]?: FixCardData } = {};
  for (const key of ['failure', 'bridge', 'diy', 'host'] as const) {
    const value = values[key];
    if (value !== undefined) out[key] = value;
  }
  return out;
}

export function gateViewOf(snapshot: PreflightSnapshot, env: GateViewEnv, t: Translate): GateView {
  const facts: GateFacts = { deployment: env.deployment, retried: env.retried, host: env.host };
  const failure = failureFixOf(snapshot, t);
  const fallback = bridgeFallbackOf(snapshot, facts, t);
  const bridge = fallback === undefined ? bridgeFixOf(snapshot, t, env.bridgeFixes) : fallbackFixOf(fallback);
  const diy = diyFixOf(snapshot, facts, t);
  const host = hostFixOf(snapshot, t, env.deployment, env.host);
  return {
    action: gateActionOf(snapshot),
    hint: gateHintOf(snapshot, env.host, t),
    steps: snapshot.steps.map((step) => stepViewOf(step, snapshot, env.host, t)),
    cards: cardsOf({ failure, bridge, diy, host }),
    retryTarget: retryTargetOf(snapshot),
  };
}
