import type { ToolDefinition, ToolOutputDefinition, ToolRunContext } from '../../../contract/unit/module-context.js';
import type { ApprovalCall, ApprovalDetail, ApprovalFacts, ApprovalVerdict } from './tool-approval.js';

export type Parsed<T> =
  | { readonly kind: 'ok'; readonly value: T }
  | { readonly kind: 'refuse'; readonly reason: string };

export function ok<T>(value: T): Parsed<T> {
  return { kind: 'ok', value };
}

export function refuse(reason: string): Parsed<never> {
  return { kind: 'refuse', reason };
}

export function acceptAll<T>(value: T): Parsed<T> {
  return ok(value);
}

export type ToolApprovalText = ApprovalDetail | ((call: ApprovalCall) => ApprovalDetail);

/**
 * 写工具的审批口径：解析拒绝与审批文案的共同来源。
 * `headline` 是唯一必填项；`question`、`fallback` 缺省取整对 `headline`，`reason` 缺省取 `headline` 的中文侧。
 */
export interface ToolApproval {
  readonly headline: ToolApprovalText;
  readonly reason?: string | ((call: ApprovalCall) => string) | undefined;
  readonly question?: ToolApprovalText | undefined;
  readonly fallback?: ToolApprovalText | undefined;
  readonly detail?: ToolApprovalText | undefined;
}

export interface ReadToolSpec<I, O> {
  readonly name: string;
  readonly description: string;
  readonly parameters: Record<string, unknown>;
  readonly output: ToolOutputDefinition;
  readonly parse: (args: unknown) => Parsed<I>;
  readonly run: (parsed: I, exec: ToolRunContext | undefined) => Promise<O>;
}

export interface WriteToolSpec<I, O> extends ReadToolSpec<I, O> {
  readonly approval: ToolApproval;
  readonly preflight?: (parsed: I) => Promise<string | undefined>;
}

export interface ToolSpec<I, O> extends ReadToolSpec<I, O> {
  readonly approval?: ToolApproval | undefined;
  readonly preflight?: (parsed: I) => Promise<string | undefined>;
}

export const WRITE_TOOL_MARK = Symbol.for('dsh-workbench.write-tool');

function requiredOf(parameters: Record<string, unknown>): readonly unknown[] {
  const required = parameters['required'];
  return Array.isArray(required) ? required : [];
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function safeParse<I>(spec: ToolSpec<I, unknown>, args: unknown): Parsed<I> {
  if (typeof spec.parse !== 'function') return refuse(`${spec.name}: 没有参数解析，这次调用不执行`);
  try {
    return spec.parse(args);
  } catch (error) {
    return refuse(messageOf(error));
  }
}

function definitionOf<I, O>(spec: ToolSpec<I, O>, approval: ToolApproval | undefined): ToolDefinition {
  const definition: ToolDefinition = {
    name: spec.name,
    description: spec.description,
    parameters: spec.parameters,
    output: spec.output,
    async execute(raw: unknown, exec: ToolRunContext | undefined) {
      const parsed = safeParse(spec, raw);
      if (parsed.kind === 'refuse') throw new Error(parsed.reason);
      return spec.run(parsed.value, exec);
    },
  };
  Object.defineProperty(definition, WRITE_TOOL_MARK, { value: { ...spec, approval }, enumerable: false });
  return definition;
}

function approvalOf(spec: WriteToolSpec<unknown, unknown>): ToolApproval {
  if (spec.approval === undefined || spec.approval.headline === undefined) {
    throw new Error(`writeTool: ${spec.name} needs approval.headline`);
  }
  return spec.approval;
}

export function writeTool<I, O>(spec: WriteToolSpec<I, O>): ToolDefinition {
  const approval = approvalOf(spec as unknown as WriteToolSpec<unknown, unknown>);
  if (typeof spec.parse !== 'function') throw new Error('writeTool: parse is required');
  if ((spec.parse as unknown) === (acceptAll as unknown) && requiredOf(spec.parameters).length > 0) {
    throw new Error('writeTool: acceptAll requires no required fields');
  }
  return definitionOf(spec, approval);
}

export function readTool<I, O>(spec: ReadToolSpec<I, O>): ToolDefinition {
  if (typeof spec.parse !== 'function') throw new Error('readTool: parse is required');
  if ((spec.parse as unknown) === (acceptAll as unknown) && requiredOf(spec.parameters).length > 0) {
    throw new Error('readTool: acceptAll requires no required fields');
  }
  return definitionOf(spec, undefined);
}

/**
 * 解析表的最小条目：审批策略与执行复验只需要 `parse`。
 * 模块侧由 `parseTableOf` 从工具声明收集；工作台自己的写工具可以只给 `parse`。
 */
export interface ParseEntry {
  readonly parse: (args: unknown) => Parsed<unknown>;
}

export type ParseTable = ReadonlyMap<string, ParseEntry>;

export function specOf(tool: ToolDefinition): ToolSpec<unknown, unknown> | undefined {
  return Object.getOwnPropertyDescriptor(tool, WRITE_TOOL_MARK)?.value as ToolSpec<unknown, unknown> | undefined;
}

export function parseTableOf(tools: readonly ToolDefinition[]): ParseTable {
  const table = new Map<string, ParseEntry>();
  for (const tool of tools) {
    const spec = specOf(tool);
    if (spec !== undefined) table.set(tool.name, spec);
  }
  return table;
}

export function parseDenyOf(
  parses: ParseTable,
  call: { readonly name?: string | undefined; readonly arguments?: unknown },
): string | undefined {
  const name = call.name;
  if (name === undefined) return undefined;
  const spec = parses.get(name);
  if (spec === undefined) return undefined;
  const parsed = spec.parse(call.arguments);
  return parsed.kind === 'refuse' ? parsed.reason : undefined;
}

function resolveText(
  value: ToolApprovalText | undefined,
  call: ApprovalCall,
): ApprovalDetail | undefined {
  if (value === undefined) return undefined;
  return typeof value === 'function' ? value(call) : value;
}

function reasonOf(approval: ToolApproval, call: ApprovalCall, headline: ApprovalDetail): string {
  const declared = approval.reason;
  if (typeof declared === 'string') return declared;
  if (typeof declared === 'function') return declared(call);
  const zh = headline.zh.trim();
  return zh === '' ? headline.en : zh;
}

function verdictOf(spec: ToolSpec<unknown, unknown>, call: ApprovalCall): ApprovalVerdict {
  const approval = spec.approval;
  if (approval === undefined) return { kind: 'read' };
  const parsed = safeParse(spec, call.arguments);
  if (parsed.kind === 'refuse') return { kind: 'deny', reason: parsed.reason };
  const headline = resolveText(approval.headline, call);
  if (headline === undefined || headline.zh.trim() === '' || headline.en.trim() === '') {
    return {
      kind: 'deny',
      reason: `${spec.name}: 这次调用的审批标题是空的，无法说清要做什么，先不要发起审批`,
    };
  }
  const question = resolveText(approval.question, call) ?? headline;
  const fallback = resolveText(approval.fallback, call) ?? headline;
  const preflight = spec.preflight;
  const ask: ApprovalVerdict = {
    kind: 'ask',
    reason: reasonOf(approval, call, headline),
    headline,
    question,
    fallback,
    ...(preflight === undefined
      ? {}
      : {
          preflight: async () => {
            const parsedNow = safeParse(spec, call.arguments);
            if (parsedNow.kind === 'refuse') return parsedNow.reason;
            return preflight(parsedNow.value);
          },
        }),
  };
  return ask;
}

export interface DefineToolsOptions {
  readonly register: (tool: ToolDefinition) => () => void;
  readonly generated?: readonly string[] | undefined;
  readonly writes?: readonly string[] | undefined;
}

/**
 * 把一组工具变成 `mount()` 的返回值：注册入口、审批策略与审批详情入口。
 * 审批策略先用同一份 `parse` 做拒绝预过滤，再按 `approval` 生成 `ask`。
 */
export interface DefinedTools {
  readonly registerTools: () => (() => void)[];
  readonly needsApproval: (call: ApprovalCall) => ApprovalVerdict;
  readonly approvalDetail: (call: ApprovalCall) => ApprovalFacts | undefined;
}

export function defineTools(
  tools: readonly ToolDefinition[],
  options: DefineToolsOptions,
): DefinedTools {
  const specs = new Map<string, ToolSpec<unknown, unknown>>();
  const writes = new Set(options.writes ?? []);
  for (const tool of tools) {
    const spec = specOf(tool);
    if (spec === undefined) {
      if (writes.has(tool.name)) {
        throw new Error(`defineTools: ${tool.name} is declared to write but was not built by writeTool`);
      }
      continue;
    }
    specs.set(tool.name, spec);
  }
  const generated = options.generated;
  if (generated !== undefined) {
    const actual = tools.map((tool) => tool.name).sort();
    const expected = [...generated].sort();
    if (actual.length !== expected.length || actual.some((name, index) => name !== expected[index])) {
      throw new Error(`defineTools: generated names ${expected.join(', ')} do not match ${actual.join(', ')}`);
    }
  }
  const specAt = (call: ApprovalCall): ToolSpec<unknown, unknown> | undefined =>
    call.name === undefined ? undefined : specs.get(call.name);
  return {
    registerTools: () => tools.map((tool) => options.register(tool)),
    needsApproval: (call) => {
      const spec = specAt(call);
      if (spec === undefined) return { kind: 'read' };
      try {
        return verdictOf(spec, call);
      } catch (error) {
        return { kind: 'deny', reason: messageOf(error) };
      }
    },
    approvalDetail: (call) => {
      const spec = specAt(call);
      const approval = spec?.approval;
      if (approval === undefined) return undefined;
      return resolveText(approval.detail, call);
    },
  };
}
