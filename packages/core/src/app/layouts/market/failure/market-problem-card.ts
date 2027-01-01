import type { ApiError, Translate } from '@dsh-workbench/shared';
import { faultPromptOf, firstLineOf } from '@dsh-workbench/shared';
import type { FailureCardExtras, FailureCardModel } from './failure-card-text';
import type { MarketDisplayState, MarketNoticeReason, MarketReadProblem } from '../market-rows/market-display';
import type { MarketProblem, MarketRow, MarketRowAction } from '../market-rows/market-row-types';

type ProblemCard = FailureCardModel & FailureCardExtras;

const NOTE_IN_CARD: ReadonlySet<MarketProblem['kind']> = new Set(['drift', 'workbench-broken']);

export function problemCardCarriesNote(problem: MarketProblem | undefined): boolean {
  return problem !== undefined && NOTE_IN_CARD.has(problem.kind);
}

function promptOf(t: Translate, step: string, why: string, detail: string | undefined): string {
  const reason = firstLineOf(detail);
  return faultPromptOf(
    {
      screen: t('askAgent.screen.market'),
      step,
      problem: { why, ...(reason === undefined ? {} : { reason }) },
    },
    t,
  );
}

function base(t: Translate): ProblemCard {
  return {
    command: '',
    output: '',
    exitCode: null,
    title: undefined,
    fact: '',
    fixLabel: '',
    fix: '',
    actionLabel: t('panels.market.retry'),
    actionFirst: true,
    outputLabel: t('panels.market.problem.outputShow'),
    hideOutputLabel: t('panels.market.problem.outputHide'),
  };
}

function promptCard(
  t: Translate,
  input: {
    readonly step: string;
    readonly why: string;
    readonly fact?: string | undefined;
    readonly detail?: string | undefined;
    readonly detailLabels?: boolean | undefined;
  },
): ProblemCard {
  return {
    ...base(t),
    title: input.why,
    fact: input.fact ?? '',
    output: input.detail ?? '',
    fix: promptOf(t, input.step, input.why, input.detail),
    fixLabel: t('askAgent.copy'),
    ...(input.detailLabels === true
      ? {
          outputLabel: t('panels.market.problem.detail'),
          hideOutputLabel: t('panels.market.problem.hideDetail'),
        }
      : {}),
  };
}

export function rowProblemCardOf(t: Translate, row: MarketRow): ProblemCard | undefined {
  const problem = row.problem;
  if (problem === undefined) return undefined;
  if (problem.kind === 'self-update') return selfUpdateFailureCardOf(t, problem.detail ?? '');
  const step = row.label ?? t(row.titleKey);
  if (problem.kind === 'startup') {
    return {
      ...promptCard(t, {
        step,
        why: t('env.unit.failed'),
        fact: t('env.unit.failedHint'),
        detail: problem.detail,
      }),
      title: undefined,
    };
  }
  if (problem.kind === 'workbench-broken') {
    const why = t('panels.market.problem.workbenchTitle');
    const command = problem.command ?? '';
    return {
      ...base(t),
      title: why,
      fact: command === '' ? t('panels.market.problem.workbenchFactNoCommand') : t('panels.market.problem.workbenchFact'),
      command,
      showCommand: command !== '',
      ...(command === '' ? {} : { fix: command, fixLabel: t('panels.market.problem.copyCommand') }),
      actionFirst: false,
      askAgent: promptOf(t, why, why, command),
    };
  }
  if (problem.kind === 'reinstall') {
    return {
      ...promptCard(t, {
        step,
        why: t('panels.market.problem.reinstallTitle'),
        fact: t('panels.market.problem.reinstallFact'),
        detail: problem.detail,
      }),
      title: t('panels.market.problem.reinstallTitle'),
    };
  }
  const why = t('panels.market.problem.driftTitle');
  return {
    ...base(t),
    title: why,
    fact: t('panels.market.problem.driftFact', {
      declared: problem.declared,
      installed: problem.installed,
    }),
    askAgent: promptOf(t, step, why, `${problem.declared} / ${problem.installed}`),
    actionLabel: t('panels.market.reinstall'),
  };
}

export function problemActionOf(row: MarketRow): MarketRowAction | undefined {
  if (row.problem?.kind === 'drift') return 'install-version';
  if (row.problem?.kind === 'reinstall' || row.problem?.kind === 'self-update') {
    return 'update-workbench';
  }
  return undefined;
}

function readCardOf(titleKey: string, factKey: string) {
  return (t: Translate, detail: string | undefined): ProblemCard => {
    const why = t(titleKey);
    return promptCard(t, {
      step: why,
      why,
      fact: t(factKey),
      detail,
      detailLabels: true,
    });
  };
}

export const capabilityReadCardOf = readCardOf('panels.market.problem.capabilityTitle', 'panels.market.problem.capabilityFact');
export const manifestsTimeoutCardOf = readCardOf('panels.market.problem.manifestsTimeoutTitle', 'panels.market.problem.manifestsTimeoutFact');
export const versionsReadCardOf = readCardOf('panels.market.problem.versionsTitle', 'panels.market.problem.versionsFact');
export const pluginsReadCardOf = readCardOf('panels.market.problem.pluginsTitle', 'panels.market.problem.pluginsFact');
export const listReadCardOf = readCardOf('panels.market.problem.listTitle', 'panels.market.problem.listFact');

export function problemCardOf(t: Translate, problem: MarketReadProblem): ProblemCard {
  switch (problem.kind) {
    case 'capability':
      return capabilityReadCardOf(t, problem.detail);
    case 'manifests-timeout':
      return manifestsTimeoutCardOf(t, problem.detail);
    case 'manifests':
      return listReadCardOf(t, problem.detail ?? '');
    case 'versions':
      return versionsReadCardOf(t, problem.detail);
    case 'plugins':
      return pluginsReadCardOf(t, problem.detail);
  }
}

const SNAPSHOT_REASON_KEYS: Readonly<Record<MarketNoticeReason, string>> = {
  timeout: 'panels.market.snapshotTimeout',
  network: 'panels.market.snapshotNetwork',
  http: 'panels.market.snapshotHttp',
};

export function snapshotReadCardOf(
  t: Translate,
  input: {
    readonly reason: MarketNoticeReason;
    readonly busy: boolean;
    readonly error: ApiError;
  },
): ProblemCard {
  const why = t('panels.market.problem.snapshotTitle');
  const detail = [t(SNAPSHOT_REASON_KEYS[input.reason]), input.error.message, input.error.detail ?? '', input.error.hint ?? '']
    .filter((line) => line !== '')
    .join('\n');
  const reason = t(SNAPSHOT_REASON_KEYS[input.reason]);
  return {
    ...promptCard(t, {
      step: why,
      why,
      fact: t(input.busy ? 'panels.market.problem.snapshotFactBusy' : 'panels.market.problem.snapshotFact'),
      detail,
      detailLabels: true,
    }),
    fix: faultPromptOf(
      { screen: t('askAgent.screen.market'), step: why, problem: { why, reason: `${reason}：${input.error.message}` } },
      t,
    ),
  };
}

export function snapshotNoticeCardOf(t: Translate, display: MarketDisplayState): ProblemCard | undefined {
  const notice = display.notice;
  if (notice === null || notice.kind !== 'snapshot-error') return undefined;
  return snapshotReadCardOf(t, {
    reason: notice.reason,
    busy: display.inProgress.length > 0,
    error: notice.error,
  });
}

export function selfUpdateFailureCardOf(t: Translate, detail: string): ProblemCard {
  const why = t('panels.market.selfUpdateFailed');
  return promptCard(t, { step: why, why, detail });
}
