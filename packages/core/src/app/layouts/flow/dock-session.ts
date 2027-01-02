import { looseRecordOrUndefined } from '@dsh-workbench/shared';
export function dockSessionId(session: unknown): string {
  if (typeof session === 'string') return session;
  const record = looseRecordOrUndefined(session);
  if (record !== undefined) {
    const id = record['sessionId'];
    if (typeof id === 'string') return id;
  }
  return '';
}
