import { describe, expect, it } from 'vitest';
import { DIY_OUTPUT, OUTPUT, plainJson, textOutput } from '../tools/tool-output';

type SchemaNode = Record<string, unknown>;

function accepts(node: SchemaNode, value: unknown): boolean {
  const oneOf = node['oneOf'];
  if (Array.isArray(oneOf)) {
    return (oneOf as SchemaNode[]).filter((branch) => accepts(branch, value)).length === 1;
  }
  const type = node['type'];
  if (type === 'object') {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    const record = value as Record<string, unknown>;
    const properties = (node['properties'] ?? {}) as Record<string, SchemaNode>;
    const every = Object.entries(properties).every(([key, child]) => !(key in record) || accepts(child, record[key]));
    if (!every) return false;
    const required = (node['required'] ?? []) as string[];
    if (!required.every((key) => key in record)) return false;
    if (node['additionalProperties'] === false) return Object.keys(record).every((key) => key in properties);
    return true;
  }
  if (type === 'array') {
    return Array.isArray(value) && value.every((entry) => accepts((node['items'] ?? {}) as SchemaNode, entry));
  }
  if (type === 'string') return typeof value === 'string';
  if (type === 'boolean') return typeof value === 'boolean';
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value);
  return true;
}

describe('工具返回的文本外壳', () => {
  it('默认只认 text 一格，其余字段放行', () => {
    expect(OUTPUT.schema).toEqual({
      type: 'object',
      properties: { text: { type: 'string' } },
      additionalProperties: true,
    });
  });

  it('要额外字段就叠在 text 后面，不改 text 的口径', () => {
    const output = textOutput({ sources: { type: 'array', items: { type: 'object' } } });

    expect(Object.keys(output.schema.properties ?? {})).toEqual(['text', 'sources']);
  });

  it('render 拿 text 直接上屏；没有 text 就退成 JSON', () => {
    expect(OUTPUT.render(undefined, { text: '好了' })).toEqual([{ type: 'text', text: '好了' }]);
    expect(OUTPUT.render(undefined, { other: 1 })).toEqual([{ type: 'text', text: '{"other":1}' }]);
  });

  it('★ 出去的形状必须是 lossless JSON：显式 undefined 会让整把工具判失败', () => {
    const value = { unit: 'demo', panel: { ok: true }, nothing: undefined };

    expect(JSON.stringify(plainJson(value))).not.toContain('nothing');
    expect(structuredClone(plainJson(value))).toStrictEqual(plainJson(value));
  });

  it('★ DIY_OUTPUT 收得住 install 的两种形状：装（变更对象）与发布（安装命令是字符串）', () => {
    const schema = DIY_OUTPUT.schema as unknown as SchemaNode;
    const published = {
      text: '已发到市场索引',
      install: 'dsh plugin --profile workbench add @dsh-workbench/module-demo@0.1.0',
    };
    const installed = { text: '装好了', install: { application: 'applied', stage: 'install' } };

    expect(accepts(schema, published)).toBe(true);
    expect(accepts(schema, installed)).toBe(true);
    expect(accepts(schema, { install: 42 })).toBe(false);
  });
});
