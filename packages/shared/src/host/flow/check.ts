import { planProblemOf } from '../data/data-plan.js';
import { flowShapeOf } from './cursor.js';
import type { FlowStepShape } from './cursor.js';
import { flowUses } from './scan.js';
import { FLOW_LIMITS, flowRangeProblemOf, flowStepIdProblem } from './limits.js';
import type {
  FlowActionRegistry,
  FlowActionStep,
  FlowAgentStep,
  FlowAiStep,
  FlowCheck,
  FlowCheckOptions,
  FlowDataStep,
  FlowDefinition,
  FlowForEach,
  FlowPredicate,
  FlowProblem,
  FlowRetry,
  FlowValue,
} from './types.js';

type AddProblem = (path: string, problem: string) => void;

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

function checkCommon(
  step: FlowActionStep | FlowAgentStep | FlowAiStep,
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
  const poll = 'poll' in step ? step.poll : undefined;
  if (poll !== undefined) {
    if ('agent' in step || 'ai' in step) {
      add(`${at}.poll`, `${'agent' in step ? 'agent' : 'ai'} 步骤不支持 poll`);
      return;
    }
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
  if (step.when !== undefined) {
    checkPredicate(step.when, `${at}.when`, { seen, item: false, value: false }, add);
  }
  checkRetry(step.retry, at, add);
  if (step.open !== undefined && typeof step.open !== 'boolean') add(`${at}.open`, 'open 要是 true / false');
  for (const problem of planProblemOf(step.data)) {
    add(`${at}.data.${problem.path}`, problem.problem);
  }
  if ('poll' in step) add(`${at}.poll`, 'data 步骤不支持 poll');
  if ('forEach' in step) add(`${at}.forEach`, 'data 步骤不支持 forEach');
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
  checkCommon(shape.step, at, seen, add);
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
    if (shape.kind === 'none') {
      const node = shape.step;
      if (options.external !== true) add(`${at}`, '没有执行体的步骤只能用 open 跑，run 跑不了');
      if (node.when !== undefined) {
        checkPredicate(node.when, `${at}.when`, { seen, item: false, value: false }, add);
      }
      if ('with' in node) add(`${at}`, '没有执行体的步骤不能带 with');
      if (node.retry !== undefined) checkRetry(node.retry, at, add);
      if (node.poll !== undefined) {
        const poll = node.poll;
        if (!Number.isFinite(poll.everyMs) || poll.everyMs < 1) add(`${at}.poll.everyMs`, 'poll.everyMs 要是正数');
        if (!Number.isFinite(poll.maxMs) || poll.maxMs < 0) add(`${at}.poll.maxMs`, 'poll.maxMs 不能为负');
        checkPredicate(poll.until, `${at}.poll.until`, { seen, item: false, value: true }, add);
      }
      checkForEach(node.forEach, at, seen, add);
      if (node.schema !== undefined && (typeof node.schema !== 'object' || node.schema === null)) {
        add(`${at}.schema`, 'schema 要是对象');
      }
      if (node.tools !== undefined) {
        for (const one of node.tools.allow ?? []) {
          if (typeof one !== 'string' || one.trim() === '') add(`${at}.tools.allow`, '工具名不能为空');
        }
      }
      seen.add(node.id);
      return;
    }

    if (shape.kind === 'flow') {
      const node = shape.step;
      if (node.when !== undefined) {
        checkPredicate(node.when, `${at}.when`, { seen, item: false, value: false }, add);
      }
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

    checkCommon(node, at, seen, add);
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
