import { describe, expect, it } from 'vitest';
import type { DshToolRunContext } from '@dsh-workbench/shared/host-internal/base';
import type { DebugState } from '@dsh-workbench/shared/host-internal/diy';
import { panelsApprovalFor } from '../approval/approval-policy';
import { panelsParseTable } from '../tools/parse-table';
import { compilePanelsApprovalPolicy, compilePanelsParseTable, type PanelsToolDescriptor } from '../tools/tool-descriptor';
import { panelsToolDescriptorsOf } from '../tools/panels-tool-descriptors';
import { recordPrepareToolDescriptor } from '../diy-record/diy-record-prepare-tool';
import { panelsToolDefinitionOf } from '../tools/tool-registry-guard';
import {
  ALL_TOOLS,
  DIY_DEBUG_PAUSE_TOOL,
  DIY_DEBUG_RESUME_TOOL,
  DIY_DEBUG_START_TOOL,
  DIY_DEBUG_STOP_TOOL,
  DIY_PLAN_TOOL,
  DIY_PUBLISH_TOOL,
  DIY_RECORD_PREPARE_TOOL,
  DIY_RECORD_STOP_TOOL,
  DIY_SHOW_TOOL,
  DIY_STEP_TOOL,
  DIY_TOOLS,
  LONG_TASKS_STOP_TOOL,
  MARKET_DISABLE_TOOL,
  MARKET_ENABLE_TOOL,
  MODULES_INSTALL_BUNDLE_TOOL,
  MODULES_INSTALL_TOOL,
  MODULES_UNINSTALL_PLUGIN_TOOL,
  MODULES_UNINSTALL_TOOL,
  MODULES_UPDATE_DEPENDENCY_TOOL,
  MODULES_UPDATE_PLUGIN_TOOL,
  MODULES_UPDATE_TOOL,
  MODULES_UPDATE_WORKBENCH_TOOL,
  PANELS_FOLLOW_TOOL,
  PANELS_HIDE_TOOL,
  PANELS_LIST_TOOL,
  PANELS_MOVE_TOOL,
  PANELS_RESET_TOOL,
  PANELS_SHOW_TOOL,
  READ_TOOLS,
  WRITE_TOOLS,
  panelsUnit,
} from '../../unit';
import { stopRuns } from '../../__tests__/approval-samples';

const descriptors = panelsToolDescriptorsOf();
const byName = new Map(descriptors.map((descriptor) => [descriptor.name, descriptor]));

function descriptorOf(name: string) {
  const found = byName.get(name);
  if (found === undefined) throw new Error(`没有 descriptor：${name}`);
  return found;
}

function parseOf(name: string) {
  const parse = descriptorOf(name).parse;
  if (parse === undefined) throw new Error(`没有 parse：${name}`);
  return parse;
}

const held: DebugState = {
  sessionId: 's1',
  phase: 'paused',
  workspacePath: '/w',
  title: '工作台',
  board: '/w',
  unit: 'demo',
  name: 'demo',
  startedAt: 0,
  at: 0,
};

describe('descriptor 分类矩阵：一份列表即整套工具', () => {
  it('★ DIY 整族（除方案与发布）与 HIDE 显式 allow，方案与发布仍走自己的审批', () => {
    const allowed = [
      ...DIY_TOOLS.filter((name) => name !== DIY_PUBLISH_TOOL && name !== DIY_PLAN_TOOL),
      PANELS_HIDE_TOOL,
    ];
    for (const name of allowed) {
      const descriptor = descriptorOf(name);
      expect(descriptor.approval, name).toBeDefined();
      expect(descriptor.approval?.({ name, arguments: {} }, {}), name).toEqual({ kind: 'allow' });
    }
    expect(descriptorOf(DIY_PUBLISH_TOOL).approval).toBeDefined();
  });

  it('★ 录制准备 descriptor 原样并入聚合表，不另拷一份', () => {
    expect(byName.get(recordPrepareToolDescriptor.name)).toBe(recordPrepareToolDescriptor);
  });

  it('★ 名字、writes 与 unit.ts 的 manifest 逐项对账', () => {
    expect(descriptors.map((descriptor) => descriptor.name).sort()).toEqual([...ALL_TOOLS].sort());
    expect(new Set(descriptors.map((descriptor) => descriptor.name)).size).toBe(descriptors.length);
    for (const descriptor of descriptors) {
      expect(descriptor.writes, descriptor.name).toBe((WRITE_TOOLS as readonly string[]).includes(descriptor.name));
      expect(descriptor.writes, descriptor.name).toBe((READ_TOOLS as readonly string[]).includes(descriptor.name) ? false : true);
      expect(panelsUnit.tools.find((tool) => tool.name === descriptor.name)?.writes, descriptor.name).toBe(
        descriptor.writes,
      );
      expect(typeof descriptor.execute, descriptor.name).toBe('function');
      expect(typeof descriptor.description === 'string' || typeof descriptor.description === 'function').toBe(true);
      expect(descriptor.parameters === undefined, descriptor.name).toBe(false);
      expect(descriptor.output, descriptor.name).toBeDefined();
    }
  });

  it('★ ParseTable 只收录写工具，且每个写工具都有显式 parse', () => {
    const table = compilePanelsParseTable(descriptors);
    expect([...table.keys()].sort()).toEqual([...WRITE_TOOLS].sort());
    expect([...panelsParseTable().keys()].sort()).toEqual([...WRITE_TOOLS].sort());
    for (const descriptor of descriptors) {
      expect(descriptor.parse !== undefined, descriptor.name).toBe(descriptor.writes);
    }
  });

  it('★ 预检只覆盖现有那十三把工具，其余不新增', () => {
    const prechecked = descriptors
      .filter((descriptor) => descriptor.precheck !== undefined)
      .map((descriptor) => descriptor.name)
      .sort();
    expect(prechecked).toEqual(
      [
        PANELS_SHOW_TOOL,
        PANELS_HIDE_TOOL,
        PANELS_MOVE_TOOL,
        MODULES_INSTALL_TOOL,
        MODULES_UPDATE_TOOL,
        MODULES_UNINSTALL_TOOL,
        MODULES_UPDATE_PLUGIN_TOOL,
        MODULES_UNINSTALL_PLUGIN_TOOL,
        DIY_DEBUG_START_TOOL,
        DIY_DEBUG_PAUSE_TOOL,
        DIY_DEBUG_RESUME_TOOL,
        DIY_DEBUG_STOP_TOOL,
        DIY_RECORD_PREPARE_TOOL,
      ].sort(),
    );
    for (const name of [
      PANELS_FOLLOW_TOOL,
      PANELS_RESET_TOOL,
      MODULES_INSTALL_BUNDLE_TOOL,
      MODULES_UPDATE_DEPENDENCY_TOOL,
      MODULES_UPDATE_WORKBENCH_TOOL,
    ]) {
      expect(descriptorOf(name).precheck, name).toBeUndefined();
    }
  });

  it('★ parse 的必填 / 可选参数按现有口径', () => {
    expect(parseOf(PANELS_SHOW_TOOL)({})).toMatchObject({ kind: 'refuse', reason: expect.stringContaining('缺少 id') });
    expect(parseOf(PANELS_SHOW_TOOL)({ id: 'issues' })).toMatchObject({ kind: 'ok' });
    expect(parseOf(PANELS_SHOW_TOOL)({ id: 'issues', scope: 'machine' })).toMatchObject({ kind: 'ok' });
    expect(parseOf(PANELS_MOVE_TOOL)({ id: 'issues', scope: 'machine' })).toMatchObject({
      kind: 'refuse',
      reason: expect.stringContaining('机器级默认板没有顺序这一说'),
    });
    expect(parseOf(PANELS_FOLLOW_TOOL)({ scope: 'machine' })).toMatchObject({
      kind: 'refuse',
      reason: expect.stringContaining('恢复跟随'),
    });
    expect(parseOf(PANELS_FOLLOW_TOOL)({})).toMatchObject({ kind: 'ok' });
    expect(parseOf(MODULES_INSTALL_TOOL)({})).toMatchObject({ kind: 'refuse', reason: expect.stringContaining('缺少 id') });
    expect(parseOf(MODULES_UPDATE_DEPENDENCY_TOOL)({})).toMatchObject({ kind: 'refuse' });
    expect(parseOf(MODULES_UPDATE_PLUGIN_TOOL)({})).toMatchObject({ kind: 'refuse' });
    expect(parseOf(MODULES_INSTALL_BUNDLE_TOOL)({})).toMatchObject({ kind: 'refuse', reason: expect.stringContaining('缺少 spec') });
    expect(parseOf(MODULES_UPDATE_WORKBENCH_TOOL)({})).toMatchObject({ kind: 'ok' });
    expect(parseOf(MARKET_ENABLE_TOOL)({})).toMatchObject({ kind: 'ok' });
    expect(parseOf(MARKET_DISABLE_TOOL)({})).toMatchObject({ kind: 'ok' });
    expect(parseOf(DIY_DEBUG_START_TOOL)({})).toMatchObject({ kind: 'ok' });
    expect(parseOf(LONG_TASKS_STOP_TOOL)({})).toMatchObject({ kind: 'ok' });
    expect(parseOf(DIY_RECORD_PREPARE_TOOL)({})).toMatchObject({ kind: 'refuse', reason: expect.stringContaining('需要该页面的 url') });
    expect(parseOf(DIY_PLAN_TOOL)({ destination: 'nowhere', summary: 'x' })).toMatchObject({ kind: 'refuse' });
    expect(parseOf(DIY_SHOW_TOOL)({})).toMatchObject({ kind: 'refuse' });
    expect(descriptorOf(DIY_STEP_TOOL).parse).toBeUndefined();
    expect(descriptorOf(DIY_STEP_TOOL).writes).toBe(false);
    expect(descriptorOf(DIY_RECORD_STOP_TOOL).parse).toBeUndefined();
    expect(descriptorOf(DIY_RECORD_STOP_TOOL).writes).toBe(false);
  });

  it('★ 预检先于 allow：HIDE 仍直接 allow，但 switch 预检先拦', () => {
    const switchDenyOf = (id: string): string | undefined =>
      id === 'ghost' ? '没有这个模块：ghost（可用：issues）' : undefined;
    const policy = compilePanelsApprovalPolicy(descriptors, { probes: { switchDenyOf } });
    expect(policy({ name: PANELS_HIDE_TOOL, arguments: { id: 'ghost' } })).toMatchObject({ kind: 'deny' });
    expect(policy({ name: PANELS_HIDE_TOOL, arguments: { id: 'issues' } })).toEqual({ kind: 'allow' });
    expect(descriptorOf(PANELS_HIDE_TOOL).approval?.({ name: PANELS_HIDE_TOOL, arguments: { id: 'issues' } }, {})).toEqual({
      kind: 'allow',
    });
  });

  it('★ 预检先于 allow：调试暂停 / 结束先查调试预检', () => {
    const withDebug = (state: DebugState | null) =>
      compilePanelsApprovalPolicy(descriptors, { probes: { debugOf: () => state } });
    expect(withDebug(null)({ name: DIY_DEBUG_PAUSE_TOOL, arguments: {} })).toMatchObject({ kind: 'deny' });
    expect(withDebug(held)({ name: DIY_DEBUG_STOP_TOOL, arguments: {}, session: 's1' })).toEqual({ kind: 'allow' });
    expect(withDebug(held)({ name: DIY_DEBUG_PAUSE_TOOL, arguments: {}, session: 's1' })).toMatchObject({ kind: 'deny' });
  });

  it('★ 生产策略口径：DIY_PLAN 的 allow / ask / deny，LONG_TASKS_STOP 是否带 runs', () => {
    const plan = { name: DIY_PLAN_TOOL, arguments: { destination: 'board', summary: '盯库存' }, session: 's1' };
    expect(panelsApprovalFor()(plan)).toEqual({ kind: 'allow' });
    expect(panelsApprovalFor()({ name: DIY_PLAN_TOOL, arguments: { destination: 'nowhere', summary: 'x' } })).toMatchObject({
      kind: 'deny',
    });
    const planBody = {
      see: ['哪几样低于 10 件'],
      do: ['点一下看明细'],
      agent: ['每天九点对一次账'],
      data: ['公司库存表，只读'],
      shots: [{ caption: '库存卡片', ascii: '库存 8 件' }],
    };
    const atPlan = panelsApprovalFor({ planStepOf: () => ({ id: 'plan', title: '确认方案' }) });
    expect(
      atPlan({
        name: DIY_PLAN_TOOL,
        arguments: { destination: 'board', summary: '盯库存', ...planBody },
        session: 's1',
      })?.kind,
    ).toBe('ask');
    const stop = { name: LONG_TASKS_STOP_TOOL, arguments: { unit: 'inventory', id: 'run-1' }, session: 's1' };
    expect(panelsApprovalFor({ longTaskRuns: stopRuns({ session: 's1' }) })(stop)).toEqual({ kind: 'allow' });
    expect(panelsApprovalFor()(stop)?.kind).toBe('ask');
    expect(panelsApprovalFor({ longTaskRuns: stopRuns() })(stop)?.kind).toBe('ask');
    expect(panelsApprovalFor({ longTaskRuns: stopRuns() })({ name: LONG_TASKS_STOP_TOOL, arguments: {} })).toEqual({ kind: 'allow' });
  });

  it('★ 录制准备的特殊分支优先级：步骤 → 已持有 → 站点 → ask', () => {
    const call = { name: DIY_RECORD_PREPARE_TOOL, arguments: { unit: 'demo', url: 'https://x.example/a' }, session: 's1' };
    const recording = () => ({ sessionId: 's1', unit: 'demo', phase: 'recording', url: 'https://x', captureFile: 'x', startedAt: 1 }) as never;
    const stepFirst = compilePanelsApprovalPolicy(descriptors, {
      planStepOf: () => ({ id: 'scan', title: '检查录制结果' }),
      recording,
      probes: { recordUrlDenyOf: () => 'url-denied' },
    });
    expect(stepFirst(call)).toMatchObject({ kind: 'deny', reason: expect.stringContaining('检查录制结果') });
    const heldFirst = compilePanelsApprovalPolicy(descriptors, {
      recording,
      probes: { recordUrlDenyOf: () => 'url-denied' },
    });
    expect(heldFirst(call)).toMatchObject({ kind: 'deny', reason: expect.stringContaining('本会话已有一场录制') });
    const urlFirst = compilePanelsApprovalPolicy(descriptors, { probes: { recordUrlDenyOf: () => 'url-denied' } });
    expect(urlFirst(call)).toEqual({ kind: 'deny', reason: 'url-denied' });
    expect(compilePanelsApprovalPolicy(descriptors, {})(call)?.kind).toBe('ask');
  });

  it('★ descriptor 的 execute 同样驱动注册后的工具', async () => {
    const descriptor = descriptorOf(PANELS_LIST_TOOL) as unknown as PanelsToolDescriptor<{
      readonly ctx: unknown;
      readonly panels: unknown;
    }>;
    const tool = panelsToolDefinitionOf(descriptor, {
      ctx: { get: () => undefined, logger: { info: () => {}, warn: () => {} } } as never,
      panels: {
        list: () => [{ id: 'issues', shown: true, order: 0, hasCard: true, source: 'user' }],
      } as never,
    });
    const exec = { agent: { session: { header: { cwd: '/w/a' } } } } as unknown as DshToolRunContext;
    const result = (await tool.execute({}, exec)) as { text: string; units: unknown[] };
    expect(result.units).toHaveLength(1);
    expect(result.text).toContain('issues');
  });
});
