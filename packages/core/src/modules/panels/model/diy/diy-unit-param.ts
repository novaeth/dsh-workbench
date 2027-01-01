import { requiredTextParse } from '../tools/tool-params';

export const UNIT_REQUIRED = {
  type: 'string',
  description: '模块标识（见 workbench_diy_status）。',
} as const;

export const UNIT_OPTIONAL_LIST = {
  type: 'string',
  description: '模块标识；不填列出全部。',
} as const;

export const UNIT_OPTIONAL_PANEL = {
  type: 'string',
  description: '模块标识；不填查看全部。',
} as const;

export const UNIT_OPTIONAL_WORKSPACE = {
  type: 'string',
  description: '模块标识；不填 = 当前工作区唯一的模块。',
} as const;

export const UNIT_OPTIONAL_SOLE = {
  type: 'string',
  description: '模块标识；不填时仅在只有一个已安装模块时可用。',
} as const;

export const UNIT_STEP = {
  type: 'string',
  description: '模块标识。',
} as const;

export const UNIT_LONG_TASK = {
  type: 'string',
  description: '长任务所属的模块标识（如 inventory）。',
} as const;

export const UNIT_ID_INVENTORY = {
  type: 'string',
  description: '模块标识（如 inventory）。',
} as const;

export const UNIT_ID_ISSUES = {
  type: 'string',
  description: '模块标识（如 issues）。',
} as const;

export const UNIT_PARSE_HINT = '模块标识；已安装与可用见 workbench_diy_status';
export const UNIT_ID_ISSUES_PARSE_HINT = '模块标识，如 issues';

export const UNIT_PARAMETERS = {
  type: 'object',
  properties: { unit: UNIT_REQUIRED },
  required: ['unit'],
  additionalProperties: false,
} as const;

export function unitParseOf(tool: string): ReturnType<typeof requiredTextParse> {
  return requiredTextParse(tool, 'unit', UNIT_PARSE_HINT);
}
