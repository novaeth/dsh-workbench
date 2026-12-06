import { optionalOf } from '@dsh-workbench/shared';
import type { ApiResponse, InstallFailure, WriteChannel, WriteOutcome } from '@dsh-workbench/shared';

export function writeRoute(channel: WriteChannel, resource: string): string {
  if (channel === 'provision') return 'provision';
  return `${channel}/${resource}`;
}

function pendingBuildsOf(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const names = value.filter((name): name is string => typeof name === 'string' && name !== '');
  return names.length === 0 ? undefined : names;
}

function installFailureOf(value: unknown): InstallFailure | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const record = value as Record<string, unknown>;
  if (typeof record.kind !== 'string' || typeof record.command !== 'string') return undefined;
  return value as InstallFailure;
}

export function writeOutcomeOf<T>(response: ApiResponse<T> | null, networkText: string): WriteOutcome<T> {
  if (response === null) return { ok: false, message: networkText, origin: 'transport', journaled: false };
  if (!response.ok) {
    const box = response as {
      readonly error?:
        | {
            readonly message?: unknown;
            readonly detail?: unknown;
            readonly helpUrl?: unknown;
            readonly failure?: unknown;
            readonly pendingBuilds?: unknown;
          }
        | undefined;
      readonly text?: unknown;
      readonly journaled?: unknown;
      readonly requestId?: unknown;
    };
    const own = typeof box.error?.message === 'string' && box.error.message !== '' ? box.error.message : undefined;
    const fallback = typeof box.text === 'string' && box.text !== '' ? box.text : networkText;
    const detail = typeof box.error?.detail === 'string' ? box.error.detail : undefined;
    const helpUrl =
      typeof box.error?.helpUrl === 'string' && box.error.helpUrl !== '' ? box.error.helpUrl : undefined;
    const failure = installFailureOf(box.error?.failure);
    const pendingBuilds = pendingBuildsOf(box.error?.pendingBuilds);
    const requestId = typeof box.requestId === 'string' && box.requestId !== '' ? box.requestId : undefined;
    return {
      ok: false,
      message: own ?? fallback,
      origin: 'host',
      journaled: box.journaled === true,
      ...optionalOf('requestId', requestId),
      ...optionalOf('detail', detail),
      ...optionalOf('helpUrl', helpUrl),
      ...optionalOf('failure', failure),
      ...optionalOf('pendingBuilds', pendingBuilds),
    };
  }
  return { ok: true, value: response };
}
