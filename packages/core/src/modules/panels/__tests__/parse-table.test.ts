import { describe, expect, it } from 'vitest';
import { panelsParseTable } from '../model/tools/parse-table';
import {
  DIY_PLAN_TOOL,
  DIY_RECORD_PREPARE_TOOL,
  MODULES_INSTALL_BUNDLE_TOOL,
  MODULES_INSTALL_TOOL,
  PANELS_FOLLOW_TOOL,
  PANELS_MOVE_TOOL,
  PANELS_SHOW_TOOL,
  WRITE_TOOLS,
} from '../unit';

const table = panelsParseTable();

function parseOf(name: string) {
  const entry = table.get(name);
  if (entry === undefined) throw new Error(`解析表没有 ${name} 的条目`);
  return entry.parse;
}

describe('解析表覆盖：每个写工具都有显式条目', () => {
  it('WRITE_TOOLS 里每一把都有条目', () => {
    const missing = WRITE_TOOLS.filter((name) => !table.has(name));
    expect(missing).toEqual([]);
  });
});

describe('方案工具：参数层拒绝与执行同一处来源', () => {
  it('首次调用（去向 + 复述）放行', () => {
    expect(parseOf(DIY_PLAN_TOOL)({ destination: 'board', summary: '记一下库存' })).toMatchObject({ kind: 'ok' });
  });

  it('去向非法 / 复述为空 / 死字段都拒绝', () => {
    expect(parseOf(DIY_PLAN_TOOL)({ destination: 'nowhere', summary: 'x' })).toMatchObject({ kind: 'refuse' });
    expect(parseOf(DIY_PLAN_TOOL)({ destination: 'board', summary: '  ' })).toMatchObject({ kind: 'refuse' });
    expect(parseOf(DIY_PLAN_TOOL)({ destination: 'board', summary: 'x', cells: [] })).toMatchObject({
      kind: 'refuse',
      reason: expect.stringContaining('cells 没有消费者'),
    });
  });

  it('带方案内容时校验四段：缺 see 拒绝并点名', () => {
    const verdict = parseOf(DIY_PLAN_TOOL)({
      destination: 'board',
      summary: 'x',
      do: ['加一格'],
      shots: [{ caption: '卡片', ascii: '┌─┐\n│ │\n└─┘' }],
    });
    expect(verdict).toMatchObject({ kind: 'refuse', reason: expect.stringContaining('see') });
  });

  it('★★ 方案字段已定义就算内容：坏类型当场拒', () => {
    expect(parseOf(DIY_PLAN_TOOL)({ destination: 'board', summary: 'x', see: '不是数组' })).toMatchObject({
      kind: 'refuse',
      reason: expect.stringContaining('invalid plan: 缺少 see'),
    });
  });
});

describe('面板族：参数层拒绝在审批前', () => {
  it('show / move 缺 id 拒绝；scope 非法拒绝', () => {
    expect(parseOf(PANELS_SHOW_TOOL)({})).toMatchObject({ kind: 'refuse', reason: expect.stringContaining('缺少 id') });
    expect(parseOf(PANELS_SHOW_TOOL)({ id: 'issues', scope: 'everywhere' })).toMatchObject({
      kind: 'refuse',
      reason: expect.stringContaining('无法识别的 scope'),
    });
    expect(parseOf(PANELS_SHOW_TOOL)({ id: 'issues' })).toMatchObject({ kind: 'ok' });
    expect(parseOf(PANELS_SHOW_TOOL)({ id: 'issues', scope: 'machine' })).toMatchObject({ kind: 'ok' });
  });

  it('move / follow 在 machine 作用域拒绝（沿用旧口径）', () => {
    expect(parseOf(PANELS_MOVE_TOOL)({ id: 'issues', scope: 'machine' })).toMatchObject({
      kind: 'refuse',
      reason: expect.stringContaining('机器级默认板没有顺序这一说'),
    });
    expect(parseOf(PANELS_FOLLOW_TOOL)({ scope: 'machine' })).toMatchObject({
      kind: 'refuse',
      reason: expect.stringContaining('没有"恢复跟随"这一操作'),
    });
    expect(parseOf(PANELS_FOLLOW_TOOL)({})).toMatchObject({ kind: 'ok' });
  });
});

describe('模块 / 市场族：必填字段拒绝', () => {
  it('install 缺 id 拒绝；install_bundle 缺 spec 拒绝（沿用旧口径）', () => {
    expect(parseOf(MODULES_INSTALL_TOOL)({})).toMatchObject({ kind: 'refuse', reason: expect.stringContaining('缺少 id') });
    expect(parseOf(MODULES_INSTALL_BUNDLE_TOOL)({})).toMatchObject({
      kind: 'refuse',
      reason: expect.stringContaining('缺少 spec'),
    });
    expect(parseOf(MODULES_INSTALL_BUNDLE_TOOL)({ spec: '@scope/module@1.2.3' })).toMatchObject({ kind: 'ok' });
  });
});

describe('录制：url 必填（沿用旧口径）', () => {
  it('缺 url 拒绝；带 url 放行', () => {
    expect(parseOf(DIY_RECORD_PREPARE_TOOL)({})).toMatchObject({
      kind: 'refuse',
      reason: expect.stringContaining('需要该页面的 url'),
    });
    expect(parseOf(DIY_RECORD_PREPARE_TOOL)({ url: 'https://example.com/form' })).toMatchObject({ kind: 'ok' });
  });
});
