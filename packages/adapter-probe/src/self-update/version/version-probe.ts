import { setTimeout as delay } from 'node:timers/promises';
import { runtimePinOf } from '@dsh-workbench/shared/host-internal/runtime';
import {
  OPENCLI_PIN,
  OPENCLI_PIN_ENV,
  OPENCLI_SUPPORTED_RANGE,
  opencliUsableVerdictOf,
  opencliVersionOf,
} from '@dsh-workbench/adapter-runtime';

export type OpencliVersionRun =
  | { kind: 'ok'; stdout: string }
  | { kind: 'nonzero'; detail: string }
  | { kind: 'error'; detail: string }
  | { kind: 'stalled'; detail: string };

export interface VersionProbeInput {
  readonly run: () => Promise<OpencliVersionRun>;
  readonly attempts: number;
  readonly installed?: (() => boolean) | undefined;
  readonly log: (line: string) => void;
}

export interface OpencliVersionVerdict {
  readonly ok: boolean;
  readonly missing: boolean;
  readonly behind?: boolean | undefined;
  readonly installedVersion?: string | undefined;
  readonly detail: string;
  readonly stalled: boolean;
}

const RETRY_DELAY_MS = 1_000;

export async function probeOpencliVersion(input: VersionProbeInput): Promise<OpencliVersionVerdict> {
  const attempts = Math.max(1, input.attempts);
  let result = await input.run();
  for (let attempt = 1; attempt < attempts && result.kind === 'nonzero'; attempt += 1) {
    input.log(`> 再探一次（第 ${String(attempt + 1)} 次）`);
    await delay(RETRY_DELAY_MS);
    result = await input.run();
  }
  if (result.kind === 'ok') {
    const detail = result.stdout.trim().split('\n')[0] ?? '';
    const version = opencliVersionOf(detail);
    const pin = runtimePinOf(OPENCLI_PIN, OPENCLI_PIN_ENV);
    const verdict = opencliUsableVerdictOf({ version, pin, range: OPENCLI_SUPPORTED_RANGE });
    if (version !== undefined) {
      if (verdict === 'out-of-range') {
        return { ok: false, missing: true, installedVersion: version, detail: `装的是 ${version}，这段只认 ${OPENCLI_SUPPORTED_RANGE}`, stalled: false };
      }
      if (verdict === 'in-range') {
        return { ok: false, missing: false, behind: true, installedVersion: version, detail: `装的是 ${version}，这段固定 ${pin}`, stalled: false };
      }
    }
    return { ok: true, missing: false, ...(version === undefined ? {} : { installedVersion: version }), detail, stalled: false };
  }
  const onDisk = input.installed?.() === true;
  return {
    ok: false,
    missing: result.kind === 'nonzero' && !onDisk,
    detail: result.detail,
    stalled: result.kind === 'stalled',
  };
}
