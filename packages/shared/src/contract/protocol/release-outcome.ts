export const RELEASE_EXIT_NEEDS_USER = 3;
export const RELEASE_EXIT_RESUMABLE = 4;

export interface ReleaseExtraFields {
  readonly [key: string]: unknown;
}

export type ReleaseNeedsUserFields = ReleaseExtraFields & {
  readonly step: string;
  readonly text: string;
  readonly command?: string | undefined;
};

export type ReleaseNeedsUser = ReleaseExtraFields & {
  readonly step: string;
  readonly text: string;
  readonly command: string;
};

export type ReleaseNeedsUserPayload = ReleaseExtraFields & {
  readonly ok: false;
  readonly target?: string | undefined;
  readonly needsUser: ReleaseNeedsUserFields;
};

export type ReleaseResumeState = ReleaseExtraFields & {
  readonly phase: string;
  readonly unit?: string | undefined;
  readonly target?: string | undefined;
  readonly version?: string | undefined;
  readonly branch?: string | undefined;
};

export type ReleaseResumablePayload = ReleaseExtraFields & {
  readonly ok: false;
  readonly resumable: true;
  readonly text: string;
  readonly resume: ReleaseResumeState;
};

export type ReleaseGitSummary = ReleaseExtraFields & {
  readonly url?: string | undefined;
  readonly tag?: string | undefined;
  readonly commit?: string | undefined;
};

export type ReleaseMarketSummary = ReleaseExtraFields & {
  readonly url?: string | undefined;
  readonly branch?: string | undefined;
  readonly commit?: string | undefined;
  readonly entry?: string | undefined;
  readonly updated?: boolean | undefined;
  readonly planned?: boolean | undefined;
  readonly path?: string | undefined;
  readonly reason?: string | undefined;
};

export type ReleaseChangelogSummary = ReleaseExtraFields & {
  readonly action?: string | undefined;
  readonly version?: string | undefined;
};

export type ReleaseSummary = ReleaseExtraFields & {
  readonly ok?: boolean | undefined;
  readonly target?: string | undefined;
  readonly name?: string | undefined;
  readonly version?: string | undefined;
  readonly text?: string | undefined;
  readonly stop?: string | undefined;
  readonly verified?: boolean | undefined;
  readonly preflight?: boolean | undefined;
  readonly dryRun?: boolean | undefined;
  readonly refresh?: boolean | undefined;
  readonly refreshed?: boolean | undefined;
  readonly files?: readonly string[] | undefined;
  readonly changes?: readonly string[] | undefined;
  readonly install?: string | undefined;
  readonly file?: string | undefined;
  readonly registry?: string | undefined;
  readonly git?: ReleaseGitSummary | undefined;
  readonly market?: ReleaseMarketSummary | undefined;
  readonly changelog?: ReleaseChangelogSummary | undefined;
  readonly labels?: readonly string[] | undefined;
  readonly category?: string | undefined;
};

export type ReleaseOutcomePayload = ReleaseNeedsUserPayload | ReleaseResumablePayload | ReleaseSummary;

export type ReleaseOutcome =
  | { readonly kind: 'done'; readonly payload?: ReleaseSummary | undefined }
  | {
      readonly kind: 'needs-user';
      readonly payload: ReleaseNeedsUserPayload;
      readonly needs: ReleaseNeedsUser;
    }
  | {
      readonly kind: 'resumable';
      readonly payload: ReleaseResumablePayload;
      readonly resume: ReleaseResumeState;
    }
  | { readonly kind: 'failed'; readonly payload?: ReleaseSummary | undefined };

function recordOf(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function needsUserFieldsOf(
  step: string,
  text: string,
  command?: string | undefined,
  extra: Readonly<Record<string, unknown>> = {},
): ReleaseNeedsUserFields {
  return {
    step,
    text,
    ...(command === undefined ? {} : { command }),
    ...extra,
  };
}

export function needsUserOutcomeOf(
  needs: ReleaseNeedsUserFields,
  target?: string | undefined,
): ReleaseNeedsUserPayload {
  return {
    ok: false,
    ...(target === undefined ? {} : { target }),
    needsUser: needs,
  };
}

export function resumableOutcomeOf(text: string, resume: ReleaseResumeState): ReleaseResumablePayload {
  return { ok: false, resumable: true, text, resume };
}

export function releaseOutcomeOf(
  exitCode: number | null,
  payload: Readonly<Record<string, unknown>> | undefined,
): ReleaseOutcome {
  if (exitCode === RELEASE_EXIT_NEEDS_USER && payload !== undefined) {
    const raw = recordOf(payload['needsUser']);
    const needs: ReleaseNeedsUser = {
      ...raw,
      step: textOf(raw['step']),
      text: textOf(raw['text']),
      command: textOf(raw['command']),
    };
    return {
      kind: 'needs-user',
      payload: payload as ReleaseNeedsUserPayload,
      needs,
    };
  }
  if (exitCode === RELEASE_EXIT_RESUMABLE && payload !== undefined) {
    const raw = recordOf(payload['resume']);
    return {
      kind: 'resumable',
      payload: payload as ReleaseResumablePayload,
      resume: { ...raw, phase: textOf(raw['phase']) },
    };
  }
  if (exitCode === 0) {
    return { kind: 'done', ...(payload === undefined ? {} : { payload: payload as ReleaseSummary }) };
  }
  return { kind: 'failed', ...(payload === undefined ? {} : { payload: payload as ReleaseSummary }) };
}
