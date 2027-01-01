import { requiredTextParse } from '../tools/tool-params';

export const UNIT_PARAMETER = {
  type: 'string',
  description: '模块标识（见 workbench_diy_status）。',
} as const;

export const UNIT_PARAMETERS = {
  type: 'object',
  properties: { unit: UNIT_PARAMETER },
  required: ['unit'],
  additionalProperties: false,
} as const;

export function unitParseOf(tool: string): ReturnType<typeof requiredTextParse> {
  return requiredTextParse(tool, 'unit', '模块标识；已安装与可用见 workbench_diy_status');
}
