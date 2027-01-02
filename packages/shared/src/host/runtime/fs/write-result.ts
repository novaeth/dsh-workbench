import { looseRecordOrUndefined } from '../../../contract/guards.js';
export const FAILURE_UNNAMED_MESSAGE = '这一步没有成功，也没说为什么';

export function writeResultForClient(value: unknown, code: string): unknown {
  if (typeof value !== 'object' || value === null) return value;
  const box = value as Record<string, unknown>;
  const existing = box['error'];
  if (box['ok'] !== false || looseRecordOrUndefined(existing) !== undefined) return value;
  const text = box['text'];
  const detail = box['detail'];
  return {
    ok: false,
    error: {
      code,
      message: typeof text === 'string' && text.trim() !== '' ? text : FAILURE_UNNAMED_MESSAGE,
      ...(typeof detail === 'string' ? { detail } : {}),
    },
  };
}
