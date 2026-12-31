import { planProblemOf } from '../data/data-plan.js';
import { FLOW_SHAPE_FIELDS, flowShapeOf, flowShapeSupports } from './cursor.js';
import type { FlowShapeField, FlowShapeKind, FlowStepShape } from './cursor.js';
import { flowUses } from './scan.js';
import { FLOW_LIMITS, flowRangeProblemOf, flowStepIdProblem } from './limits.js';
import type {
  FlowActionRegistry,
  FlowAgentStep,
  FlowAiStep,
  FlowCheck,
  FlowCheckOptions,
  FlowDataStep,
  FlowDefinition,
  FlowForEach,
  FlowNodeStep,
  FlowPoll,
  FlowPredicate,
  FlowProblem,
  FlowRetry,
  FlowValue,
} from './types.js';

type AddProblem = (path: string, problem: string) => void;

const SHAPE_FIELDS: readonly FlowShapeField[] = [
  'when',
  'with',
  'retry',
  'poll',
  'forEach',
  'schema',
  'tools',
];

interface CheckContext {
  readonly seen: ReadonlySet<string>;
  readonly item: boolean;
  readonly value: boolean;
}

function checkValue(value: FlowValue, path: string, context: CheckContext, add: AddProblem): void {
  if ('$lit' in value) return;
  if ('$default' in value) {
    checkValue(value.$default[0], `${path}.$default[0]`, context, add);
    checkValue(value.$default[1], `${path}.$default[1]`, context, add);
    return;
  }
  if (!('$ref' in value)) {
    add(path, '不是合法的取值表达式');
    return;
  }
  const ref = value.$ref.trim();
  if (ref === '') {
    add(path, '$ref 不能为空');
    return;
  }
  const parts = ref.split('.').filter((part) => part !== '');
  const root = parts[0];
  if (root === undefined) {
    add(path, '$ref 不能为空');
    return;
  }
  if (root === 'in') return;
  if (root === 'steps') {
    const id = parts[1];
    if (id === undefined) {
      add(path, '$ref 指向 steps 时要写到步骤 id');
      return;
    }
    if (!context.seen.has(id)) add(path, `$ref 引用了还没出现的步骤：${id}`);
    return;
  }
  if (root === 'item') {
    if (!context.item) add(path, '$ref 的 item 只在 forEach 步骤里可用');
    return;
  }
  if (root === 'value') {
    if (!context.value) add(path, '$ref 的 value 只在 poll.until 里可用');
    return;
  }
  add(path, `$ref 只能从 in / steps / item / value 起头：${ref}`);
}

function checkPredicate(
  predicate: FlowPredicate,
  path: string,
  context: CheckContext,
  add: AddProblem,
): void {
  if ('$eq' in predicate) {
    checkValue(predicate.$eq[0], `${path}.$eq[0]`, context, add);
    checkValue(predicate.$eq[1], `${path}.$eq[1]`, context, add);
    return;
  }
  if ('$in' in predicate) {
    checkValue(predicate.$in[0], `${path}.$in[0]`, context, add);
    return;
  }
  if ('$exists' in predicate) {
    checkValue(predicate.$exists, `${path}.$exists`, context, add);
    return;
  }
  if ('$and' in predicate) {
    predicate.$and.forEach((item, index) => {
      checkPredicate(item, `${path}.$and[${index}]`, context, add);
    });
    return;
  }
  if ('$not' in predicate) {
    checkPredicate(predicate.$not, `${path}.$not`, context, add);
    return;
  }
  add(path, '不是合法的谓词');
}

function checkRetry(retry: FlowRetry | undefined, at: string, add: AddProblem): void {
  if (retry === undefined) return;
  const attempts = flowRangeProblemOf('retry.attempts', retry.attempts, FLOW_LIMITS.retryAttempts);
  if (attempts !== undefined) add(`${at}.retry.attempts`, attempts);
  if (retry.delayMs !== undefined) {
    const delay = flowRangeProblemOf('retry.delayMs', retry.delayMs, FLOW_LIMITS.retryDelayMs);
    if (delay !== undefined) add(`${at}.retry.delayMs`, delay);
  }
}

function checkForEach(
  forEach: FlowForEach | undefined,
  at: string,
  seen: ReadonlySet<string>,
  add: AddProblem,
): void {
  if (forEach === undefined) return;
  checkValue(forEach.over, `${at}.forEach.over`, { seen, item: false, value: false }, add);
  if (forEach.as.trim() === '') add(`${at}.forEach.as`, 'forEach.as 不能为空');
  const max = flowRangeProblemOf('forEach.max', forEach.max, FLOW_LIMITS.forEachMax);
  if (max !== undefined) add(`${at}.forEach.max`, max);
}

function checkPoll(
  poll: FlowPoll,
  at: string,
  seen: ReadonlySet<string>,
  item: boolean,
  add: AddProblem,
): void {
  const every = flowRangeProblemOf('poll.everyMs', poll.everyMs, FLOW_LIMITS.pollEveryMs);
  if (every !== undefined) add(`${at}.poll.everyMs`, every);
  const max = flowRangeProblemOf('poll.maxMs', poll.maxMs, FLOW_LIMITS.pollMaxMs);
  if (max !== undefined) add(`${at}.poll.maxMs`, max);
  else if (poll.maxMs !== 0 && poll.maxMs < poll.everyMs) {
    add(`${at}.poll.maxMs`, 'poll.maxMs 不能小于 everyMs');
  }
  if (
    poll.onTimeout !== undefined &&
    poll.onTimeout !== 'fail' &&
    poll.onTimeout !== 'continue'
  ) {
    add(`${at}.poll.onTimeout`, 'poll.onTimeout 只能是 fail 或 continue');
  }
  checkPredicate(poll.until, `${at}.poll.until`, { seen, item, value: true }, add);
}

function checkUnsupportedFields(shape: FlowStepShape, at: string, add: AddProblem): void {
  const allowed = FLOW_SHAPE_FIELDS[shape.kind];
  for (const field of SHAPE_FIELDS) {
    if (!(field in shape.step) || allowed.includes(field)) continue;
    if (shape.kind === 'none' && field === 'with') add(at, '没有执行体的步骤不能带 with');
    else add(`${at}.${field}`, `${shape.kind} 步骤不支持 ${field}`);
  }
}

interface FlowStepFields {
  readonly when?: FlowPredicate | undefined;
  readonly retry?: FlowRetry | undefined;
  readonly poll?: FlowPoll | undefined;
  readonly forEach?: FlowForEach | undefined;
  readonly schema?: Readonly<Record<string, unknown>> | undefined;
  readonly tools?: { readonly allow?: readonly string[]; readonly deny?: readonly string[] } | undefined;
}

function checkStepRules(
  kind: FlowShapeKind,
  step: FlowStepFields,
  at: string,
  seen: ReadonlySet<string>,
  add: AddProblem,
): void {
  const item = step.forEach !== undefined;
  if (step.when !== undefined) {
    checkPredicate(step.when, `${at}.when`, { seen, item: false, value: false }, add);
  }
  checkForEach(step.forEach, at, seen, add);
  checkRetry(step.retry, at, add);
  if (step.poll !== undefined && flowShapeSupports(kind, 'poll')) {
    checkPoll(step.poll, at, seen, item, add);
  }
}

function checkNodeFields(
  node: FlowNodeStep,
  at: string,
  seen: ReadonlySet<string>,
  add: AddProblem,
): void {
  checkStepRules('none', node, at, seen, add);
  if (node.schema !== undefined && (typeof node.schema !== 'object' || node.schema === null)) {
    add(`${at}.schema`, 'schema 要是对象');
  }
  if (node.tools !== undefined) {
    for (const one of node.tools.allow ?? []) {
      if (typeof one !== 'string' || one.trim() === '') add(`${at}.tools.allow`, '工具名不能为空');
    }
  }
}

interface PromptSpec {
  readonly prompt: FlowValue;
  readonly images?: FlowValue | undefined;
  readonly schema?: Readonly<Record<string, unknown>> | undefined;
  readonly provider?: string | undefined;
  readonly model?: string | undefined;
}

function checkPromptSpec(
  spec: PromptSpec,
  at: string,
  label: string,
  item: boolean,
  seen: ReadonlySet<string>,
  add: AddProblem,
): void {
  checkValue(spec.prompt, `${at}.${label}.prompt`, { seen, item, value: false }, add);
  if ('$lit' in spec.prompt && typeof spec.prompt.$lit !== 'string') {
    add(`${at}.${label}.prompt`, `${label}.prompt 要是个字符串`);
  }
  if (spec.images !== undefined) {
    checkValue(spec.images, `${at}.${label}.images`, { seen, item, value: false }, add);
  }
  if (
    spec.schema !== undefined &&
    (typeof spec.schema !== 'object' || spec.schema === null || spec.schema['type'] !== 'object')
  ) {
    add(`${at}.${label}.schema`, `${label}.schema 要是对象根的 JSON Schema`);
  }
  for (const key of ['provider', 'model'] as const) {
    const value = spec[key];
    if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
      add(`${at}.${label}.${key}`, `${label}.${key} 不能为空`);
    }
  }
}

function checkData(step: FlowDataStep, at: string, seen: ReadonlySet<string>, add: AddProblem): void {
  checkStepRules('data', step, at, seen, add);
  if (step.open !== undefined && typeof step.open !== 'boolean') add(`${at}.open`, 'open 要是 true / false');
  for (const problem of planProblemOf(step.data)) {
    add(`${at}.data.${problem.path}`, problem.problem);
  }
}

function checkAi(step: FlowAiStep, at: string, seen: ReadonlySet<string>, add: AddProblem): void {
  const spec = step.ai;
  checkPromptSpec(spec, at, 'ai', step.forEach !== undefined, seen, add);
  if (spec.temperature !== undefined) {
    const temperature = flowRangeProblemOf('temperature', spec.temperature, FLOW_LIMITS.aiTemperature, false);
    if (temperature !== undefined) add(`${at}.ai.temperature`, temperature);
  }
  if (spec.timeoutMs !== undefined) {
    const timeout = flowRangeProblemOf('timeoutMs', spec.timeoutMs, FLOW_LIMITS.aiTimeoutMs);
    if (timeout !== undefined) add(`${at}.ai.timeoutMs`, timeout);
  }
}

function checkAgent(step: FlowAgentStep, at: string, seen: ReadonlySet<string>, add: AddProblem): void {
  const spec = step.agent;
  const item = step.forEach !== undefined;
  checkPromptSpec(spec, at, 'agent', item, seen, add);
  for (const key of ['allow', 'deny'] as const) {
    const list = spec.tools?.[key];
    if (list !== undefined && !Array.isArray(list)) add(`${at}.agent.tools.${key}`, `tools.${key} 要是字符串数组`);
  }
  if (spec.cwd !== undefined) {
    checkValue(spec.cwd, `${at}.agent.cwd`, { seen, item, value: false }, add);
    if ('$lit' in spec.cwd && typeof spec.cwd.$lit !== 'string') {
      add(`${at}.agent.cwd`, 'agent.cwd 要是个字符串');
    }
  }
  for (const key of ['label', 'name', 'preset'] as const) {
    const value = spec[key];
    if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
      add(`${at}.agent.${key}`, `${key} 不能为空`);
    }
  }
  if (item && spec.name !== undefined) {
    add(`${at}.agent.name`, 'forEach 步骤里不要给 agent.name');
  }
}

function checkAgentOrAi(
  shape: Extract<FlowStepShape, { readonly kind: 'agent' | 'ai' }>,
  at: string,
  seen: Set<string>,
  add: AddProblem,
): void {
  if (shape.kind === 'agent') checkAgent(shape.step, at, seen, add);
  else checkAi(shape.step, at, seen, add);
  checkStepRules(shape.kind, shape.step, at, seen, add);
  seen.add(shape.step.id);
}

function checkFlowAt(
  flow: FlowDefinition,
  actions: Pick<FlowActionRegistry, 'has'>,
  options: FlowCheckOptions,
  prefix: string,
  add: AddProblem,
): void {
  if (flow.id.trim() === '') add(`${prefix}id`, '流程 id 不能为空');
  if (flow.title.trim() === '') add(`${prefix}title`, '流程标题不能为空');
  if (flow.steps.length === 0) add(`${prefix}steps`, '至少要有一步');
  if (options.agents === false && flowUses(flow, 'agent')) {
    add(`${prefix}steps`, '这一份运行时没有 agent 能力（没装 subagents）');
  }
  if (options.ai === false && flowUses(flow, 'ai')) {
    add(`${prefix}steps`, '这一份运行时没有模型能力（没配 llm）');
  }
  if (options.data === false && flowUses(flow, 'data')) {
    add(`${prefix}steps`, '这一份运行时没有数据读取能力（没有 data.plan）');
  }
  if (flow.target !== undefined) {
    checkValue(flow.target, `${prefix}target`, { seen: new Set(), item: false, value: false }, add);
  }
  if (flow.stopWhen !== undefined) {
    const all = new Set(flow.steps.map((step) => step.id));
    checkPredicate(flow.stopWhen, `${prefix}stopWhen`, { seen: all, item: false, value: false }, add);
  }

  const seen = new Set<string>();
  flow.steps.forEach((step, index) => {
    const at = `${prefix}steps[${index}]`;
    const idProblem = flowStepIdProblem(step.id);
    if (idProblem !== undefined) add(`${at}.id`, idProblem);
    if (seen.has(step.id)) add(`${at}.id`, `步骤 id 重复：${step.id}`);
    const shapes = ['flow', 'data', 'agent', 'ai', 'action'].filter((one) => one in step);
    if (shapes.length > 1) add(`${at}`, `一步只能是一种：现在同时有 ${shapes.join(' / ')}`);
    if (shapes.length > 0 && options.external === true) {
      add(`${at}`, `这一份流程由外部推进，步骤不能带执行体：现在有 ${shapes.join(' / ')}`);
    }
    const shape = flowShapeOf(step);
    checkUnsupportedFields(shape, at, add);
    if (shape.kind === 'none') {
      const node = shape.step;
      if (options.external !== true) add(`${at}`, '没有执行体的步骤只能用 open 跑，run 跑不了');
      checkNodeFields(node, at, seen, add);
      seen.add(node.id);
      return;
    }

    if (shape.kind === 'flow') {
      const node = shape.step;
      checkStepRules('flow', node, at, seen, add);
      if (node.with !== undefined) {
        for (const [key, value] of Object.entries(node.with)) {
          checkValue(value, `${at}.with.${key}`, { seen, item: false, value: false }, add);
        }
      }
      checkFlowAt(node.flow, actions, options, `${at}.flow.`, add);
      seen.add(node.id);
      return;
    }

    if (shape.kind === 'data') {
      const node = shape.step;
      checkData(node, at, seen, add);
      seen.add(node.id);
      return;
    }

    if (shape.kind === 'agent' || shape.kind === 'ai') {
      checkAgentOrAi(shape, at, seen, add);
      return;
    }

    const node = shape.step;
    if (node.action.trim() === '') add(`${at}.action`, '动作名不能为空');
    else if (!actions.has(node.action)) add(`${at}.action`, `注册表里没有这个动作：${node.action}`);

    const item = node.forEach !== undefined;
    if (node.with !== undefined) {
      for (const [key, value] of Object.entries(node.with)) {
        checkValue(value, `${at}.with.${key}`, { seen, item, value: false }, add);
      }
    }

    checkStepRules('action', node, at, seen, add);
    seen.add(node.id);
  });
}


export function checkFlow(
  flow: FlowDefinition,
  actions: Pick<FlowActionRegistry, 'has'>,
  options: FlowCheckOptions = {},
): FlowCheck {
  const problems: FlowProblem[] = [];
  checkFlowAt(flow, actions, options, '', (path, problem) => {
    problems.push({ path, problem });
  });
  return { ok: problems.length === 0, problems };
}
