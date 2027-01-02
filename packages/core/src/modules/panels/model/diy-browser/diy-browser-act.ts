import type { BrowserWindowMode } from '@dsh-workbench/shared/host-internal/adapters';
import { runBrowserStep, runForegroundStep, textOf, type BrowserCall, type BrowserStep, type Wire } from './diy-browser';
import { looseRecordOf, looseRecordOrUndefined } from '@dsh-workbench/shared/host-internal/guards';

export const ACT_TIMEOUT_MS = 15000;

export interface ActStep extends BrowserStep {
  readonly payload: Record<string, unknown> | undefined;
}

export async function actBrowser(
  wire: Wire | undefined,
  session: string,
  call: BrowserCall,
  timeoutMs = ACT_TIMEOUT_MS,
  window: BrowserWindowMode = 'background',
): Promise<ActStep> {
  const step =
    window === 'background'
      ? await runBrowserStep(wire, session, call, timeoutMs)
      : await runForegroundStep(wire, session, call, timeoutMs);
  return { ...step, payload: step.payload };
}

export function actErrorOf(step: ActStep): string {
  if (step.timedOut) return `运行时没在 ${String(Math.round(ACT_TIMEOUT_MS / 1000))} 秒内回来`;
  const payload = step.payload;
  const wrapped = payload?.['error'];
  const error =
    looseRecordOrUndefined(wrapped) !== undefined
      ? (wrapped as Record<string, unknown>)
      : !step.ok && payload !== undefined && typeof payload['message'] === 'string'
        ? payload
        : undefined;
  const message = textOf(error?.['message']);
  if (message !== '') {
    const hint = textOf(error?.['hint']);
    const head = hint === '' ? message : `${message}（${hint}）`;
    const extra = traceOf(error);
    return extra === '' ? head : `${head}\n${extra}`;
  }
  if (step.ok) return '';
  return step.stderr || step.stdout || '运行时报了个错';
}

function traceOf(error: Record<string, unknown> | undefined): string {
  if (error === undefined) return '';
  const lines: string[] = [];
  const candidates = error['candidates'];
  if (Array.isArray(candidates)) {
    const shown = candidates
      .slice(0, 3)
      .map((one) => {
        const row = looseRecordOf(one);
        const id = typeof row['id'] === 'number' ? String(row['id']) : textOf(row['id']);
        const title = textOf(row['title']);
        return [id, title].filter((part) => part !== '').join(' ');
      })
      .filter((one) => one !== '');
    if (shown.length > 0) lines.push(`候选：${shown.join(' / ')}`);
  }
  const trace = error['trace'];
  const dir = textOf(looseRecordOrUndefined(trace)?.['dir']);
  if (dir !== '') lines.push(`追踪：${dir}`);
  return lines.join('\n');
}

export const SWEEP_TIMEOUT_MS = 4000;
