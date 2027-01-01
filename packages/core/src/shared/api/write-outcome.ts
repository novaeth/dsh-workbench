import { optionalOf, writeFailureOf } from '@dsh-workbench/shared';
import type { ApiResponse, WriteChannel, WriteOutcome } from '@dsh-workbench/shared';

export function writeRoute(channel: WriteChannel, resource: string): string {
  if (channel === 'provision') return 'provision';
  return `${channel}/${resource}`;
}

export function writeOutcomeOf<T>(response: ApiResponse<T> | null, networkText: string): WriteOutcome<T> {
  if (response === null) return { ok: false, message: networkText, origin: 'transport', journaled: false };
  if (response.ok) return { ok: true, value: response };
  const failure = writeFailureOf(response);
  if (failure === undefined) return { ok: false, message: networkText, origin: 'host', journaled: false };
  const error = failure.error;
  return {
    ok: false,
    message: error.message !== '' ? error.message : (failure.text ?? networkText),
    origin: 'host',
    journaled: failure.journaled === true,
    ...optionalOf('requestId', failure.requestId),
    ...optionalOf('detail', error.detail),
    ...optionalOf('helpUrl', error.helpUrl),
    ...optionalOf('failure', error.failure),
    ...optionalOf('pendingBuilds', error.pendingBuilds),
  };
}
