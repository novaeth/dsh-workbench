import { DIY_STEP_TOOL } from '../../unit';

export interface StepNextContext {
  readonly destination: string | null;
  readonly pageDebug: boolean;
}

export interface StepSpec {
  readonly tool: string;
  readonly fields: readonly string[];
  readonly schema: Readonly<Record<string, unknown>>;
  readonly properties: Readonly<Record<string, unknown>>;
  readonly nextText: (context: StepNextContext) => string;
  readonly wrongToolHint: string;
}

const schemaOf = (required: readonly string[], properties: Record<string, unknown>) => ({
  type: 'object',
  required,
  properties,
});

const UNIT_PROPERTY = { type: 'string', description: '模块标识。' };
const wrongToolHint = `这一步用 ${DIY_STEP_TOOL} 提交`;

export type StepId = 'probe' | 'scan' | 'build' | 'install' | 'verify' | 'ledger';

export const STEP_SPECS: Readonly<Record<StepId, StepSpec>> = {
  probe: {
    tool: DIY_STEP_TOOL,
    fields: ['sites'],
    schema: schemaOf(['sites'], { sites: { type: 'array' } }),
    properties: {
      sites: { type: 'array', description: '读取到的站点 / 表。', items: { type: 'string' } },
    },
    nextText: () => '站点探完后提交 { sites }：读取到的站点 / 表',
    wrongToolHint,
  },
  scan: {
    tool: DIY_STEP_TOOL,
    fields: ['needsSupplement', 'gaps'],
    schema: schemaOf(['needsSupplement', 'gaps'], {
      needsSupplement: { type: 'boolean' },
      gaps: { type: 'array', items: { type: 'string' } },
    }),
    properties: {
      needsSupplement: { type: 'boolean', description: '本次是否需要再补录一段。' },
      gaps: {
        type: 'array',
        description: '仍缺少的材料（补录要补的内容），一条一句。',
        items: { type: 'string' },
      },
    },
    nextText: () => '检查录制结果后提交 { needsSupplement, gaps }',
    wrongToolHint,
  },
  build: {
    tool: DIY_STEP_TOOL,
    fields: ['unit'],
    schema: schemaOf(['unit'], { unit: { type: 'string' } }),
    properties: { unit: UNIT_PROPERTY },
    nextText: () => '写界面前先查 workbench_diy_surface（组件与令牌），完成后提交 { unit }',
    wrongToolHint,
  },
  install: {
    tool: DIY_STEP_TOOL,
    fields: ['unit', 'installed'],
    schema: schemaOf(['unit', 'installed'], { unit: { type: 'string' }, installed: { type: 'boolean' } }),
    properties: {
      unit: UNIT_PROPERTY,
      installed: { type: 'boolean', description: '是否安装成功。' },
    },
    nextText: ({ destination }) =>
      destination === 'tweak'
        ? '确认新产物已热换后提交 { unit, installed }（不重复安装；只有安装声明变化或明确要求重启时才重启）'
        : '安装完成后提交 { unit, installed }',
    wrongToolHint,
  },
  verify: {
    tool: DIY_STEP_TOOL,
    fields: ['passed', 'unverified'],
    schema: schemaOf(['passed', 'unverified'], { passed: { type: 'array' }, unverified: { type: 'array' } }),
    properties: {
      passed: { type: 'array', description: '已验证且通过的。', items: { type: 'string' } },
      unverified: { type: 'array', description: '未验证的，写明原因。', items: { type: 'string' } },
    },
    nextText: ({ pageDebug }) =>
      pageDebug
        ? '验证一遍后提交 { passed, unverified }'
        : '本机没有页面调试能力：按只读取证逐条验证，再提交 { passed, unverified }',
    wrongToolHint,
  },
  ledger: {
    tool: DIY_STEP_TOOL,
    fields: ['design'],
    schema: schemaOf(['design'], { design: { type: 'string' } }),
    properties: { design: { type: 'string', description: '本次设计保存到哪个文件。' } },
    nextText: () => '提交 { design }：本次设计保存的文件名',
    wrongToolHint,
  },
};

export function stepSpecOf(stepId: string): StepSpec | undefined {
  if (!Object.prototype.hasOwnProperty.call(STEP_SPECS, stepId)) return undefined;
  return STEP_SPECS[stepId as StepId];
}
