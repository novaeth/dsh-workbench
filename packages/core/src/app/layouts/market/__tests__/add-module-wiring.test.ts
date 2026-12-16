import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

describe('添加模块：任务跟运行时走，弹窗只是视图', () => {
  it('★ 安装任务登记在运行时里：开始 / 落定 / 失败都走它，弹窗只读快照', () => {
    const hook = read('use-add-module.ts');

    expect(hook).toContain('beginMarketAddTask');
    expect(hook).toContain('settleMarketAddTask');
    expect(hook).toContain('failMarketAddTask');
    expect(read('AddModuleDialog.tsx')).toContain('AddModuleTaskModal');
    expect(read('AddModuleDialog.tsx')).toContain('useAddTask');
    expect(read('AddModuleTaskView.tsx')).toContain('MarketAddTask');
    expect(read('use-add-task.ts')).toContain('useSyncExternalStore');
  });

  it('★ 检查（inspect）不进运行时：它仍是弹窗自己的 20 秒往返，安装才登记', () => {
    const hook = read('use-add-module.ts');

    expect(hook).toContain('INSPECT_TIMEOUT_MS');
    expect(hook).toContain('inspectBundle');
    expect(read('AddModuleWizard.tsx')).toContain("state.phase === 'inspecting'");
  });

  it('★ 页头入口由运行时派生：有任务时变「查看安装任务」，安装中也能点开看', () => {
    const panel = read('panel.tsx');
    const header = read('market-header.tsx');
    const entry = read('use-add-task.ts');

    expect(panel).toContain('useAddTaskEntry');
    expect(panel).toContain('addLabel={addEntry.label}');
    expect(panel).toContain('addDisabled={addEntry.disabled}');
    expect(entry).toContain("panels.market.add.viewTask");
    expect(entry).toContain('subscribeMarketAddTask');
    expect(entry).toContain('viewMarketAddTask');
    expect(header).toContain('addStatus');
    expect(header).toContain('addLabel');
    expect(header).toContain('taskEntryLabel');
  });

  it('★ 锁与行上动作同源：安装中写进在途事实，落定 / 关闭时释放', () => {
    const runtime = readFileSync(new URL('../rightbar/market-action-runtime.ts', HERE), 'utf8');

    expect(runtime).toContain('setMarketPending');
    expect(runtime).toContain('holdAddPending');
    expect(runtime).toContain('dropAddPending');
    const late = readFileSync(new URL('../rightbar/market-add-task-late.ts', HERE), 'utf8');
    expect(late).toContain('pendingBuilds');
  });

  it('★ 关闭规则：安装中关不掉，结果屏一关就等于结束任务', () => {
    const task = read('AddModuleTaskView.tsx');

    expect(task).toContain('if (!installed) closeTask();');
    expect(task).toContain('clearMarketAddTask()');
  });
});
