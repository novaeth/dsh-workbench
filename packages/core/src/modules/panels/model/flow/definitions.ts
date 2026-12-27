import type {
  FlowDefinition,
  FlowNodeStep,
  ReadmeShot,
} from '@dsh-workbench/shared/host';
import {
  evalPredicate,
  hostSurface,
  README_SECTION_KEYS,
  SHOT_KINDS,
} from '@dsh-workbench/shared/host';
import {
  DIY_RECORD_PREPARE_TOOL,
  DIY_RECORD_STOP_TOOL,
  DIY_STEP_TOOL,
} from '../../unit';

export interface DiyFlow extends Omit<FlowDefinition, 'steps'> {
  readonly steps: readonly FlowNodeStep[];
}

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

export type StepId = 'probe' | 'scan' | 'build' | 'install' | 'verify' | 'ledger';

export interface FlowPosition {
  readonly index: number;
  readonly total: number;
  readonly remaining: number;
}

export interface PlanApproval {
  readonly object: string;
  readonly change: string;
  readonly target: string;
  readonly impact: string;
}

export interface PlanBaseline {
  readonly available: true;
  readonly summary: string;
  readonly shots: readonly ReadmeShot[];
  readonly see: readonly string[];
  readonly do: readonly string[];
  readonly agent: readonly string[];
  readonly data: readonly string[];
  readonly approval?: PlanApproval | undefined;
}

const WRITE = ['write', 'edit'] as const;

export const HEADLESS_TITLES: Readonly<Record<string, string>> = {
  install: '安装模块',
  verify: '检查模块功能',
};

const schemaOf = (
  required: readonly string[],
  properties: Record<string, unknown>,
): Record<string, unknown> => ({ type: 'object', required, properties });

const isBuild = { $in: [{ $ref: 'in.destination' }, ['board', 'headless']] } as const;

type PlanSectionKey = (typeof README_SECTION_KEYS)[number];

export const SECTION_LABELS: Readonly<Record<PlanSectionKey, string>> = {
  see: '你会看到什么',
  do: '你能做什么',
  agent: 'agent 能做什么',
  data: '数据从哪来',
};

export const HEADLESS_LABELS: Readonly<Record<PlanSectionKey, string>> = {
  see: '输出',
  do: '触发',
  agent: '批准',
  data: '数据',
};

const PLAN_SECTION_HINTS: Readonly<Record<PlanSectionKey, string>> = {
  see: '看板：用户一眼能看到什么；无看板：输出是什么。',
  do: '看板：用户能点击或修改什么；无看板：在哪触发。',
  agent: '看板：agent 能做什么；无看板：哪些动作需要批准。',
  data: '数据从哪来、用谁的登录，以及只读取还是写入。',
};

const PLAN_SECTION_PROPERTIES: Record<string, unknown> = Object.fromEntries(
  README_SECTION_KEYS.map((key) => [
    key,
    { type: 'array', items: { type: 'string' }, description: PLAN_SECTION_HINTS[key] },
  ]),
);

export const PLAN_DRAFT_PROPERTIES: Record<string, unknown> = {
  shots: {
    type: 'array',
    description: '界面预览：看板与改模块至少一张非审批图；每张用真实文案并配图注。无看板有写工具时才要审批图。',
    items: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: [...SHOT_KINDS], description: '图的类型：卡片 / 审批 / 状态 / 其他。' },
        caption: { type: 'string', description: '图注：写清这张图画的是卡片、设置面还是审批屏。' },
        ascii: { type: 'string', description: 'ascii 内容：用界面上的真实文案，不留占位词。' },
      },
      required: ['caption', 'ascii'],
    },
  },
  approval: {
    type: 'object',
    description: '有写工具时必填；同时给一张 kind: "approval" 的审批屏。',
    properties: {
      object: { type: 'string', description: '修改项。' },
      change: { type: 'string', description: '修改后。' },
      target: { type: 'string', description: '目标位置。' },
      impact: { type: 'string', description: '影响范围。' },
    },
    required: ['object', 'change', 'target', 'impact'],
    additionalProperties: false,
  },
  ...PLAN_SECTION_PROPERTIES,
};

const PLAN_SCHEMA = schemaOf([...README_SECTION_KEYS], {
  ...PLAN_DRAFT_PROPERTIES,
  baseline: { type: 'boolean' },
});

const lockedTools = { deny: [...WRITE] } as const;
const openTools = {} as const;

const UNIT_PROPERTY = { type: 'string', description: '模块标识。' };
const wrongToolHint = `这一步用 ${DIY_STEP_TOOL} 提交`;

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

export const DIY_BOARD_FLOW: DiyFlow = {
  id: 'diy-board',
  title: '创建看板模块',
  steps: [
    { id: 'probe', title: '查看数据来源', when: isBuild, tools: lockedTools, schema: STEP_SPECS.probe.schema },
    { id: 'plan', title: '确认方案', when: isBuild, tools: lockedTools, schema: PLAN_SCHEMA },
    { id: 'build', title: '创建模块', when: isBuild, tools: openTools, schema: STEP_SPECS.build.schema },
    { id: 'install', title: '添加模块到面板', when: isBuild, tools: lockedTools, schema: STEP_SPECS.install.schema },
    { id: 'verify', title: '检查模块显示', when: isBuild, tools: lockedTools, schema: STEP_SPECS.verify.schema },
    { id: 'ledger', title: '保存这次的设计', when: isBuild, tools: openTools, schema: STEP_SPECS.ledger.schema },
  ],
};

export const DIY_TWEAK_FLOW: DiyFlow = {
  id: 'diy-tweak',
  title: '修改模块',
  steps: [
    { id: 'plan', title: '补充方案', tools: lockedTools, schema: PLAN_SCHEMA },
    { id: 'build', title: '修改模块', tools: openTools, schema: STEP_SPECS.build.schema },
    { id: 'install', title: '替换模块', tools: lockedTools, schema: STEP_SPECS.install.schema },
    { id: 'verify', title: '只检查该模块', tools: lockedTools, schema: STEP_SPECS.verify.schema },
    { id: 'ledger', title: '保存这次的设计', tools: openTools, schema: STEP_SPECS.ledger.schema },
  ],
};

export const DIY_BOARD_STEPS = DIY_BOARD_FLOW.steps.map((step) => step.id);

const RECORD_SCHEMA = schemaOf(['rows'], { rows: { type: 'array' } });

const SUPPLEMENT_SCHEMA = RECORD_SCHEMA;

const FINISH_SCHEMA = {
  type: 'object',
  required: ['done'],
  properties: { done: { type: 'boolean' } },
} as const;

export const DIY_WRITE_RECORD_FLOW: DiyFlow = {
  id: 'diy-write-record',
  title: '录制一次写入',
  steps: [
    {
      id: 'record',
      title: '录制',
      tools: { deny: [...WRITE, DIY_RECORD_STOP_TOOL] },
      schema: RECORD_SCHEMA,
    },
    {
      id: 'scan',
      title: '检查录制结果',
      tools: { deny: [...WRITE, DIY_RECORD_PREPARE_TOOL, DIY_RECORD_STOP_TOOL] },
      schema: STEP_SPECS.scan.schema,
    },
    {
      id: 'supplement',
      title: '补录',
      when: { $eq: [{ $ref: 'steps.scan.needsSupplement' }, { $lit: true }] },
      tools: { deny: [...WRITE, DIY_RECORD_STOP_TOOL] },
      schema: SUPPLEMENT_SCHEMA,
    },
    {
      id: 'finish',
      title: '完成',
      tools: { deny: [...WRITE, DIY_RECORD_PREPARE_TOOL] },
      schema: FINISH_SCHEMA,
    },
  ],
};

export const BEFORE_FLOW: ReadonlySet<string> = new Set(WRITE);

export function flowFor(destination: unknown): DiyFlow {
  if (destination === 'tweak') return DIY_TWEAK_FLOW;
  if (destination === 'write-record') return DIY_WRITE_RECORD_FLOW;
  return DIY_BOARD_FLOW;
}

export function stepSpecOf(stepId: string): StepSpec | undefined {
  if (!Object.prototype.hasOwnProperty.call(STEP_SPECS, stepId)) return undefined;
  return STEP_SPECS[stepId as StepId];
}

export function visibleSteps(
  destination: string | null,
  values: Readonly<Record<string, unknown>> = {},
): readonly { id: string; title: string }[] {
  return visibleStepsOf(flowFor(destination), destination, values);
}

export function visibleStepsOf(
  flow: DiyFlow,
  destination: string | null,
  values: Readonly<Record<string, unknown>> = {},
): readonly { id: string; title: string }[] {
  const scope = { in: destination === null ? {} : { destination }, steps: values };
  return flow.steps
    .filter((step) => destination === null || step.when === undefined || evalPredicate(step.when, scope))
    .map((step) => ({
      id: step.id,
      title:
        (destination === 'headless' ? HEADLESS_TITLES[step.id] : undefined) ?? step.title ?? step.id,
    }));
}

export function positionOf(
  step: string | null,
  destination: string | null,
  values: Readonly<Record<string, unknown>> = {},
): FlowPosition {
  const steps = visibleSteps(destination, values);
  if (step === null) return { index: 0, total: steps.length, remaining: 0 };
  const at = steps.findIndex((one) => one.id === step);
  if (at < 0) return { index: 0, total: steps.length, remaining: 0 };
  return { index: at + 1, total: steps.length, remaining: steps.length - at - 1 };
}

export function titleOf(
  step: string | null,
  destination: string | null,
  values: Readonly<Record<string, unknown>> = {},
): string {
  if (step === null) return '';
  return visibleSteps(destination, values).find((one) => one.id === step)?.title ?? step;
}

function planNextOf(destination: string | null): string {
  if (destination === 'headless') {
    return '补上输出 / 触发 / 批准 / 数据四段 { see, do, agent, data }（workbench_diy_plan）';
  }
  if (destination === 'tweak') {
    return '补上四段变化（新增 / 删除 / 修改）与改后的界面预览 { shots }（workbench_diy_plan）';
  }
  return '补上方案四段 { see, do, agent, data } 与界面预览 { shots }（workbench_diy_plan）';
}

export function nextStepTextOf(step: string, destination: string | null): string {
  if (step === 'plan') return planNextOf(destination);
  if (step === 'record') {
    return '调 workbench_diy_record_prepare 开始录制，用户操作后再调 workbench_diy_record_read 读取并推进';
  }
  if (step === 'supplement') {
    return '上一段结束后调 workbench_diy_record_prepare 开始下一段（上一段仍在录制会被拒），用户操作后再调 workbench_diy_record_read 读取并推进';
  }
  if (step === 'finish') {
    return '读完详情后调 workbench_diy_record_stop 结束录制并完成流程；缺口如实保留';
  }
  const spec = stepSpecOf(step);
  if (spec === undefined) return `${step}（workbench_diy_step）`;
  const pageDebug = step === 'verify' ? hostSurface().capabilities.pageDebug : false;
  return `${spec.nextText({ destination, pageDebug })}（${spec.tool}）`;
}

export function deniedAtStep(step: FlowNodeStep): ReadonlySet<string> {
  return new Set(step.tools?.deny ?? []);
}

function baselineItems(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  if (value.some((one) => typeof one !== 'string' || one.trim() === '')) return null;
  return value.map((one) => one.trim());
}

function baselineShots(value: unknown): ReadmeShot[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return null;
  if (
    value.some(
      (one) =>
        typeof one !== 'object' ||
        one === null ||
        typeof (one as { caption?: unknown }).caption !== 'string' ||
        typeof (one as { ascii?: unknown }).ascii !== 'string',
    )
  ) {
    return null;
  }
  return value as ReadmeShot[];
}

function baselineApproval(value: unknown): PlanApproval | null | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Record<string, unknown>;
  if (['object', 'change', 'target', 'impact'].some((key) => typeof record[key] !== 'string' || record[key] === '')) {
    return null;
  }
  return value as PlanApproval;
}

export function planBaselineOf(
  values: Readonly<Record<string, unknown>>,
  summary: string,
): PlanBaseline | undefined {
  const plan = values['plan'];
  if (typeof plan !== 'object' || plan === null || (plan as Record<string, unknown>)['baseline'] !== true) {
    return undefined;
  }
  const record = plan as Record<string, unknown>;
  const sections: Record<string, string[]> = {};
  for (const key of README_SECTION_KEYS) {
    const items = baselineItems(record[key]);
    if (items === null) return undefined;
    sections[key] = items;
  }
  const shots = baselineShots(record['shots']);
  const approval = baselineApproval(record['approval']);
  if (shots === null || approval === null) return undefined;
  return {
    available: true,
    summary,
    shots,
    see: sections['see'] ?? [],
    do: sections['do'] ?? [],
    agent: sections['agent'] ?? [],
    data: sections['data'] ?? [],
    ...(approval === undefined ? {} : { approval }),
  };
}
