import { describe, expect, it } from 'vitest';
import {
  acceptAll,
  defineTools,
  ok,
  parseDenyOf,
  parseTableOf,
  readTool,
  refuse,
  WRITE_TOOL_MARK,
  writeTool,
} from '../tool/write-tool.js';

const headline = { zh: '发布 x 到 market', en: 'Publish x to market' };

const run = async () => 'done';

const tool = (parse: any, extra: Record<string, unknown> = {}) =>
  writeTool({
    name: 'x',
    description: 'x',
    parameters: {},
    output: {} as never,
    approval: { headline },
    parse,
    run,
    ...extra,
  });

const register = () => () => {};

const defined = (parse: any, extra: Record<string, unknown> = {}) =>
  defineTools([tool(parse, extra)], { register });

describe('write-tool', () => {
  it('ok carries value', () => {
    expect(ok(1)).toEqual({ kind: 'ok', value: 1 });
  });

  it('refuse carries reason', () => {
    expect(refuse('no')).toEqual({ kind: 'refuse', reason: 'no' });
  });

  it('requires parse', () => {
    expect(() => tool(undefined)).toThrow('parse is required');
  });

  it('requires approval.headline', () => {
    expect(() => tool(() => ok(1), { approval: {} })).toThrow('needs approval.headline');
  });

  it('marks the definition without enumerating it', () => {
    const t = tool(() => ok(1));
    expect(Object.getOwnPropertySymbols(t)).toContain(WRITE_TOOL_MARK);
    expect(Object.keys(t)).not.toContain(String(WRITE_TOOL_MARK));
  });

  it('turns refuse into a throw', async () => {
    await expect((tool(() => refuse('no')).execute as any)(undefined)).rejects.toThrow('no');
  });

  it('turns a throwing parse into a refusal', async () => {
    const t = tool(() => {
      throw new Error('boom');
    });
    await expect((t.execute as any)(undefined)).rejects.toThrow('boom');
    expect(defined(() => {
      throw new Error('boom');
    }).needsApproval({ name: 'x', arguments: {} })).toEqual({ kind: 'deny', reason: 'boom' });
  });

  it('runs the parsed value and skips preflight at execute time', async () => {
    const t = tool(() => ok(2), {
      run: async (n: number) => n + 1,
      preflight: async () => {
        throw new Error('preflight belongs to the ask path');
      },
    });
    await expect((t.execute as any)(undefined)).resolves.toBe(3);
  });

  it('acceptAll rejects required fields', () => {
    expect(() => tool(acceptAll as never, { parameters: { required: ['a'] } })).toThrow(
      'acceptAll requires no required fields',
    );
    expect(() =>
      readTool({
        name: 'r',
        description: 'r',
        parameters: { required: ['a'] },
        output: {} as never,
        parse: acceptAll as never,
        run,
      }),
    ).toThrow('acceptAll requires no required fields');
  });

  it('readTool parses and runs', async () => {
    const t = readTool({
      name: 'r',
      description: 'r',
      parameters: {},
      output: {} as never,
      parse: () => ok(2),
      run: async (n: number) => n,
    });
    await expect((t.execute as any)(undefined)).resolves.toBe(2);
  });

  it('parseDenyOf returns the refuse reason', () => {
    const t = tool(() => refuse('no'));
    expect(parseDenyOf(parseTableOf([t]), { name: 'x' })).toBe('no');
    expect(parseDenyOf(parseTableOf([t]), { name: 'z' })).toBeUndefined();
  });

  it('builds a parse table from marked tools', () => {
    const t = tool(() => ok(1));
    expect(parseTableOf([t]).get('x')).toBeDefined();
    expect(parseTableOf([t]).size).toBe(1);
  });

  it('registers every tool', () => {
    const seen: string[] = [];
    const t = tool(() => ok(1));
    const r = readTool({
      name: 'r',
      description: 'r',
      parameters: {},
      output: {} as never,
      parse: () => ok(1),
      run,
    });
    const bundle = defineTools([t, r], {
      register: (entry) => {
        seen.push(entry.name);
        return () => {};
      },
    });
    bundle.registerTools();
    expect(seen).toEqual(['x', 'r']);
  });

  it('rejects a declared write tool that was not built by the api', () => {
    const plain = { name: 'y', description: 'y', parameters: {}, output: {} as never, execute: run };
    expect(() => defineTools([plain as never], { register, writes: ['y'] })).toThrow('was not built by');
  });

  it('registers a plain read tool without a mark', () => {
    const plain = { name: 'y', description: 'y', parameters: {}, output: {} as never, execute: run };
    const bundle = defineTools([plain as never], { register });
    expect(bundle.registerTools()).toHaveLength(1);
    expect(bundle.needsApproval({ name: 'y' })).toEqual({ kind: 'read' });
  });

  it('checks generated names', () => {
    const t = tool(() => ok(1));
    expect(defineTools([t], { register, generated: ['x'] }).registerTools).toBeTypeOf('function');
    expect(() => defineTools([t], { register, generated: ['y'] })).toThrow('do not match');
  });

  it('denies with the same sentence that execute throws', async () => {
    const t = tool((args: any) => (args?.path === undefined ? refuse('缺少 path') : ok(args)));
    const bundle = defineTools([t], { register });
    expect(bundle.needsApproval({ name: 'x', arguments: {} })).toEqual({ kind: 'deny', reason: '缺少 path' });
    await expect((t.execute as any)({})).rejects.toThrow('缺少 path');
  });

  it('defaults question and fallback to the headline and reason to its chinese side', () => {
    const bundle = defined(() => ok(1));
    expect(bundle.needsApproval({ name: 'x', arguments: {} })).toEqual({
      kind: 'ask',
      reason: headline.zh,
      headline,
      question: headline,
      fallback: headline,
    });
  });

  it('keeps declared question, fallback and reason', () => {
    const question = { zh: '允许发布吗', en: 'Publish now?' };
    const bundle = defined(() => ok(1), { approval: { headline, reason: '要说清了', question } });
    expect(bundle.needsApproval({ name: 'x', arguments: {} })).toEqual({
      kind: 'ask',
      reason: '要说清了',
      headline,
      question,
      fallback: headline,
    });
  });

  it('asks only when the call names a write tool', () => {
    const bundle = defined(() => ok(1));
    expect(bundle.needsApproval({ name: 'other', arguments: {} })).toEqual({ kind: 'read' });
    expect(bundle.needsApproval({ arguments: {} })).toEqual({ kind: 'read' });
  });

  it('treats a read tool as read', () => {
    const r = readTool({
      name: 'r',
      description: 'r',
      parameters: {},
      output: {} as never,
      parse: () => ok(1),
      run,
    });
    expect(defineTools([r], { register }).needsApproval({ name: 'r' })).toEqual({ kind: 'read' });
  });

  it('denies when the headline resolves empty', () => {
    const bundle = defined(() => ok(1), { approval: { headline: () => ({ zh: ' ', en: '' }) } });
    const verdict = bundle.needsApproval({ name: 'x', arguments: {} });
    expect(verdict.kind).toBe('deny');
  });

  it('runs preflight only on the ask path and re-parses first', async () => {
    const bundle = defined((args: any) => (args?.path === undefined ? refuse('缺少 path') : ok(args)), {
      preflight: async () => '工具链太旧',
    });
    const ask = bundle.needsApproval({ name: 'x', arguments: { path: 'a' } });
    expect(ask.kind).toBe('ask');
    const preflight = ask.kind === 'ask' ? ask.preflight : undefined;
    expect(preflight).toBeTypeOf('function');
    await expect(preflight?.()).resolves.toBe('工具链太旧');
    const denied = bundle.needsApproval({ name: 'x', arguments: {} });
    expect(denied.kind).toBe('deny');
  });

  it('gives approvalDetail only when one is declared', () => {
    expect(defined(() => ok(1)).approvalDetail({ name: 'x' })).toBeUndefined();
    const detail = { zh: '模块编译', en: 'Module build' };
    expect(defined(() => ok(1), { approval: { headline, detail } }).approvalDetail({ name: 'x' })).toEqual(
      detail,
    );
  });
});
