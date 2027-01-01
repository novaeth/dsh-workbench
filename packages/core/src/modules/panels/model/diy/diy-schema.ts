import { UNIT_OPTIONAL_WORKSPACE } from './diy-unit-param';

export const UNIT_PROP = UNIT_OPTIONAL_WORKSPACE;
export const SESSION_PROP = { type: 'string', description: '会话名；默认 workbench。' };

export function pageSchema(
  extra: Record<string, unknown> = {},
  required: readonly string[] = [],
): Record<string, unknown> {
  return {
    type: 'object',
    properties: { unit: UNIT_PROP, ...extra, session: SESSION_PROP },
    ...(required.length === 0 ? {} : { required }),
    additionalProperties: false,
  };
}
