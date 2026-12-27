import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFlowHost, README_SOURCE_FILE } from '@dsh-workbench/shared/host';
import type { DshToolRunContext } from '@dsh-workbench/shared/host';
import { DIY_BOARD_FLOW, DIY_TWEAK_FLOW, DIY_WRITE_RECORD_FLOW, type DiyFlow } from '../model/flow/definitions';
import { nextStepTextOf } from '../model/flow/definitions';
import { createDiyFlowRuns } from '../model/flow/runs';
import { registerDiyStepTool } from '../model/flow/step-tool';

const exec = { agent: { session: { id: 's-1' } } } as unknown as DshToolRunContext;
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const BASELINE = {
  baseline: true,
  see: ['库存 低于 10'],
  do: ['刷新'],
  agent: ['读取库存'],
  data: ['库存表'],
};

const TWEAK_BASELINE = {
  baseline: true,
  see: ['修改：卡片分成三组'],
  do: ['没变'],
  agent: ['没变'],
  data: ['没变'],
};

function rig(moduleDirectoryOf?: (unit: string) => Promise<string | null>, flow: DiyFlow = DIY_BOARD_FLOW) {
  const runs = createDiyFlowRuns({
    host: createFlowHost(),
    flow,
    onEnd: () => {},
  });
  const registered: unknown[] = [];
  const ctx = {
    get: (key: string) => (key === 'tools' ? { register: (tool: unknown) => { registered.push(tool); return () => {}; } } : undefined),
  } as never;
  registerDiyStepTool(ctx, runs, moduleDirectoryOf);
  return { runs, tool: registered[0] as { execute: (raw: unknown, exec: DshToolRunContext) => Promise<unknown> } };
}

async function atLedger(
  runs: ReturnType<typeof createDiyFlowRuns>,
  plan: Record<string, unknown> = BASELINE,
): Promise<void> {
  runs.start('s-1', { destination: 'headless', summary: '加个查库存的工具' });
  for (const value of [
    { sites: [] },
    plan,
    { unit: 'stock-tool' },
    { unit: 'stock-tool', installed: true },
    { passed: [], unverified: [] },
  ]) {
    runs.provide('s-1', value);
    await tick();
  }
}

async function atTweakLedger(
  runs: ReturnType<typeof createDiyFlowRuns>,
  plan: Record<string, unknown> = TWEAK_BASELINE,
): Promise<void> {
  runs.start('s-1', { destination: 'tweak', summary: '卡片分成三组' });
  for (const value of [
    plan,
    { unit: 'stock-tool' },
    { unit: 'stock-tool', installed: true },
    { passed: [], unverified: [] },
  ]) {
    runs.provide('s-1', value);
    await tick();
  }
}

function temporaryDirectory(): string {
  return mkdtempSync(join(tmpdir(), 'wb-plan-ledger-'));
}

function writeReadme(dir: string, value: Record<string, unknown>): void {
  writeFileSync(join(dir, README_SOURCE_FILE), JSON.stringify(value));
}

describe('流程递交工具', () => {
  it('★★ 站探那步把站点递上去，流程走到确认方案', async () => {
    const { runs, tool } = rig();
    if (tool === undefined) throw new Error('没有注册上');
    runs.start('s-1', { destination: 'board', summary: '盯库存' });

    const out = (await tool.execute({ sites: ['库存表'] }, exec)) as { step: string; text: string };

    expect(out.step).toBe('plan');
    expect(out.text).toContain('确认方案');
    expect(runs.stepOf('s-1')?.id).toBe('plan');
  });

  it('★★ 无看板那两格的名字与面板一致：安装模块 / 检查模块功能', async () => {
    const { runs, tool } = rig();
    runs.start('s-1', { destination: 'headless', summary: '加个查库存的工具' });
    runs.provide('s-1', { sites: [] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    runs.provide('s-1', { see: ['一眼'], do: ['一点'], agent: ['一件'], data: ['一处'] });
    await new Promise((resolve) => setTimeout(resolve, 0));

    const out = (await tool.execute({ unit: 'stock-tool' }, exec)) as { text: string };

    expect(out.text).toContain('安装模块');
    expect(out.text).not.toContain('添加模块到面板');
  });

  it('★★ 无看板候确认方案时不说字符画', async () => {
    const { runs, tool } = rig();
    runs.start('s-1', { destination: 'headless', summary: '加个查库存的工具' });

    const out = (await tool.execute({ sites: [] }, exec)) as { text: string };

    expect(out.text).toContain('输出 / 触发 / 批准 / 数据');
    expect(out.text).not.toContain('字符画');
  });

  it('★ 该递的字段没给就拒，并说清要递什么', async () => {
    const { runs, tool } = rig();
    runs.start('s-1', { destination: 'board', summary: '盯库存' });

    await expect(tool.execute({}, exec)).rejects.toThrow(/sites/);
  });

  it('★ 她改主意了：带原因终止，流程立刻停下', async () => {
    const { runs, tool } = rig();
    runs.start('s-1', { destination: 'board', summary: '盯库存' });

    const out = (await tool.execute({ cancel: true, reason: '她说不做了' }, exec)) as { done: boolean; text: string };

    expect(out.done).toBe(true);
    expect(out.text).toContain('她说不做了');
    expect(runs.stepOf('s-1')).toBeNull();
  });

  it('★★ 旧流程没有基线：最后一步递完仍收尾，并留下宽限说明', async () => {
    const { runs, tool } = rig();
    runs.start('s-1', { destination: 'headless', summary: '加个查库存的工具' });
    runs.provide('s-1', { sites: [] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    runs.provide('s-1', { see: ['一眼'], do: ['一点'], agent: ['一件'], data: ['一处'] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    runs.provide('s-1', { unit: 'stock-tool' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    runs.provide('s-1', { unit: 'stock-tool', installed: true });
    await new Promise((resolve) => setTimeout(resolve, 0));
    runs.provide('s-1', { passed: [], unverified: [] });
    await new Promise((resolve) => setTimeout(resolve, 0));

    const out = (await tool.execute({ design: 'design.json' }, exec)) as {
      step: string;
      done: boolean;
      text: string;
      baseline: { available: boolean };
    };

    expect(out.done).toBe(true);
    expect(out.step).toBe('');
    expect(out.text).toContain('已完成');
    expect(out.text).toContain('本次没有方案基线可比对');
    expect(out.baseline).toEqual({ available: false });
  });

  it('★ 终止不给原因就拒', async () => {
    const { runs, tool } = rig();
    runs.start('s-1', { destination: 'board', summary: '盯库存' });

    await expect(tool.execute({ cancel: true }, exec)).rejects.toThrow(/原因/);
    expect(runs.stepOf('s-1')?.id).toBe('probe');
  });

  it('★ schema 不收 done（录制完成由 record_stop 结束流程）；下一步提示点名要交的字段', async () => {
    const definition = rig().tool as unknown as {
      parameters: { properties: Record<string, { type?: string }> };
    };
    expect(definition.parameters.properties['done']).toBeUndefined();
    for (const key of ['rows', 'see', 'do', 'agent', 'data', 'shots', 'approval']) {
      expect(definition.parameters.properties[key], key).toBeUndefined();
    }

    const { runs, tool } = rig();
    runs.start('s-1', { destination: 'headless', summary: '加个查库存的工具' });
    const out = (await tool.execute({ sites: [] }, exec)) as { text: string };

    expect(out.text).toContain('{ see, do, agent, data }');
  });

  it('★★ 完成步不用 workbench_diy_step：只能由 record_stop 结束流程', async () => {
    const record = rig(undefined, DIY_WRITE_RECORD_FLOW);
    record.runs.start('s-1', { destination: 'write-record' });
    record.runs.provide('s-1', { rows: [] });
    await tick();
    expect(record.runs.stepOf('s-1')?.id).toBe('scan');
    record.runs.provide('s-1', { needsSupplement: false, gaps: [] });
    await tick();
    expect(record.runs.stepOf('s-1')?.id).toBe('finish');

    await expect(record.tool.execute({}, exec)).rejects.toThrow(/当前停在「完成」.*workbench_diy_record_stop/);
    await expect(record.tool.execute({ done: true }, exec)).rejects.toThrow(/当前停在「完成」.*workbench_diy_record_stop/);
  });

  it('★★ 录制步、补录步不能用 workbench_diy_step：指到真正推进它的工具', async () => {
    const record = rig(undefined, DIY_WRITE_RECORD_FLOW);
    record.runs.start('s-1', { destination: 'write-record' });

    await expect(record.tool.execute({}, exec)).rejects.toThrow(/当前停在「录制」.*workbench_diy_record_read/);

    record.runs.provide('s-1', { rows: [] });
    await tick();
    record.runs.provide('s-1', { needsSupplement: true, gaps: ['缺少请求体'] });
    await tick();
    expect(record.runs.stepOf('s-1')?.id).toBe('supplement');

    await expect(record.tool.execute({}, exec)).rejects.toThrow(/当前停在「补录」.*workbench_diy_record_prepare/);
  });

  it('★★ 下一步文案只有一份：方案与字段、改模块变化、查组件都同一句', () => {
    expect(nextStepTextOf('plan', 'board')).toContain('{ see, do, agent, data }');
    expect(nextStepTextOf('plan', 'headless')).toContain('输出 / 触发 / 批准 / 数据');
    expect(nextStepTextOf('plan', 'tweak')).toContain('新增 / 删除 / 修改');
    expect(nextStepTextOf('build', 'board')).toContain('workbench_diy_surface');
    expect(nextStepTextOf('build', 'board')).toContain('{ unit }');
    expect(nextStepTextOf('install', 'board')).toContain('{ unit, installed }');
    expect(nextStepTextOf('install', 'tweak')).toContain('不重复安装');
    expect(nextStepTextOf('supplement', 'write-record')).toContain('workbench_diy_record_prepare');
    expect(nextStepTextOf('supplement', 'write-record')).not.toContain('workbench_diy_step');
    expect(nextStepTextOf('finish', 'write-record')).toContain('workbench_diy_record_stop');
    expect(nextStepTextOf('finish', 'write-record')).not.toContain('workbench_diy_step');
  });
});

describe('改模块：按变化验收，不拿变更条目去比模块说明', () => {
  it('★★ 方案写「修改：… / 没变」，ledger 放行；模块说明保持正文', async () => {
    const dir = temporaryDirectory();
    try {
      writeReadme(dir, { see: ['卡片分成三组'], do: ['刷新'], agent: ['读取库存'], data: ['库存表'] });
      const { runs, tool } = rig(async () => dir, DIY_TWEAK_FLOW);
      await atTweakLedger(runs);

      const out = (await tool.execute({ design: 'design.json' }, exec)) as { done: boolean; text: string };

      expect(out.done).toBe(true);
      expect(out.text).toContain('按变化验收');
      expect(out.text).not.toContain('把模块说明改成与已批准的方案一致');
      expect(readFileSync(join(dir, README_SOURCE_FILE), 'utf8')).not.toContain('修改：');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('★ 改模块也不放过空说明：某段为空照样拦住', async () => {
    const dir = temporaryDirectory();
    try {
      writeReadme(dir, { see: [], do: ['刷新'], agent: ['读取库存'], data: ['库存表'] });
      const { runs, tool } = rig(async () => dir, DIY_TWEAK_FLOW);
      await atTweakLedger(runs);

      await expect(tool.execute({ design: 'design.json' }, exec)).rejects.toThrow(/「你会看到什么」读不到或为空/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('保存设计前比对已批准的方案', () => {
  it('★★ 四段一致就通过：忽略空白、顺序、绑定与图', async () => {
    const dir = temporaryDirectory();
    try {
      writeReadme(dir, {
        see: ['正常库存', ' 库存\n低于   10 '],
        do: [{ text: '刷新', bind: { tool: 'stock_refresh' } }],
        agent: [{ text: '读取库存', bind: { tool: 'stock_read' } }],
        data: ['库存表'],
        shots: [{ caption: '另一张图', ascii: '不参与比对' }],
        install: ['也不参与比对'],
      });
      const { runs, tool } = rig(async () => dir);
      await atLedger(runs, { ...BASELINE, see: ['库存 低于 10', '正常库存'] });

      const out = (await tool.execute({ design: 'design.json' }, exec)) as {
        done: boolean;
        baseline: { available: boolean };
      };
      expect(out.done).toBe(true);
      expect(out.baseline.available).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('★★ 某段少一条或改一条：点名该段、第一条差异与两条恢复路径', async () => {
    const dir = temporaryDirectory();
    try {
      writeReadme(dir, { see: ['改成另一句'], do: ['刷新'], agent: ['读取库存'], data: ['库存表'] });
      const { runs, tool } = rig(async () => dir);
      await atLedger(runs);

      await expect(tool.execute({ design: 'design.json' }, exec)).rejects.toThrow(
        /「输出」缺少「库存 低于 10」.*把模块说明改成与已批准的方案一致.*终止流程/,
      );
      expect(runs.stepOf('s-1')?.id).toBe('ledger');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('★ 模块说明多出一条也拒绝', async () => {
    const dir = temporaryDirectory();
    try {
      writeReadme(dir, {
        see: ['库存 低于 10'],
        do: ['刷新', '多一个按钮'],
        agent: ['读取库存'],
        data: ['库存表'],
      });
      const { runs, tool } = rig(async () => dir);
      await atLedger(runs);

      await expect(tool.execute({ design: 'design.json' }, exec)).rejects.toThrow(/「触发」多出「多一个按钮」/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('★ 找不到模块或读不到说明时不放行', async () => {
    const missing = rig(async () => null);
    await atLedger(missing.runs);
    await expect(missing.tool.execute({ design: 'design.json' }, exec)).rejects.toThrow(/没有模块「stock-tool」/);

    const dir = temporaryDirectory();
    try {
      const unreadable = rig(async () => dir);
      await atLedger(unreadable.runs);
      await expect(unreadable.tool.execute({ design: 'design.json' }, exec)).rejects.toThrow(/读不到模块.*readme\.json/);
      expect(unreadable.runs.stepOf('s-1')?.id).toBe('ledger');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('★ 损坏基线按旧流程宽限，不阻塞会话', async () => {
    const { runs, tool } = rig(async () => null);
    await atLedger(runs, { ...BASELINE, see: [] });

    const out = (await tool.execute({ design: 'design.json' }, exec)) as { done: boolean; text: string };
    expect(out.done).toBe(true);
    expect(out.text).toContain('本次没有方案基线可比对');
  });
});
