import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

describe('添加模块：任务跟运行时走，弹窗只是视图', () => {
  it('★ 安装任务登记在运行时里：开始 / 落定 / 失败都走它，弹窗只读快照', () => {
    const hook = read('add/use-add-module.ts');

    expect(hook).toContain('beginMarketAddTask');
    expect(hook).toContain('settleMarketAddTask');
    expect(hook).toContain('failMarketAddTask');
    expect(hook).toContain('const name = preset?.name ?? preview?.name');
    expect(hook).toContain('...(name === undefined ? {} : { name })');
    expect(read('add/AddModuleDialog.tsx')).toContain('AddModuleTaskModal');
    expect(read('add/AddModuleDialog.tsx')).toContain('useAddTask');
    expect(read('add/AddModuleTaskView.tsx')).toContain('MarketAddTask');
    expect(read('add/use-add-task.ts')).toContain('useSyncExternalStore');
  });

  it('★ 检查（inspect）不进运行时：它仍是弹窗自己的 20 秒往返，安装才登记', () => {
    const hook = read('add/use-add-module.ts');

    expect(hook).toContain('INSPECT_TIMEOUT_MS');
    expect(hook).toContain('inspectBundle');
    expect(read('add/AddModuleWizard.tsx')).toContain("state.phase === 'inspecting'");
  });

  it('★ 页头主按钮保持「添加模块」：任务用后台任务条显示，安装中也能点开看', () => {
    const panel = read('panel.tsx');
    const header = read('market/market-header.tsx');
    const entry = read('add/use-add-task.ts');
    const pill = read('market/market-task-pill.tsx');
    const glow = read('market/market-task-glow.ts');
    const css = read('MarketPage.module.css');

    expect(panel).toContain('useAddTaskEntry');
    expect(panel).toContain('addLabel={addEntry.label}');
    expect(panel).toContain('addDisabled={addEntry.disabled}');
    expect(entry).toContain("panels.market.add.viewTask");
    expect(entry).toContain('subscribeMarketAddTask');
    expect(entry).toContain('viewMarketAddTask');
    expect(entry).toContain('disabled: task !== null || input.busy');
    expect(header).toContain('addStatus');
    expect(header).toContain('addLabel');
    expect(header).toContain('taskEntryLabel');
    expect(header).toContain("panels.market.add.open");
    expect(header).toContain("panels.market.installing");
    expect(header).toContain('MarketTaskPill');
    expect(pill).toContain('marketTaskRunning');
    expect(pill).toContain('createBorderGlowController');
    expect(glow).toContain('GLOW.speedPxPerSecond');
    expect(css).toContain('marketTaskTrack');
    expect(css).toContain('marketTaskBeadHead');
    expect(read('add/use-add-module.ts')).toContain('label: name');
    expect(readFileSync(new URL('../rightbar/market-state/market-act.ts', HERE), 'utf8')).toContain('labelOf');
  });

  it('★ 锁与行上动作同源：安装中写进在途事实，落定 / 关闭时释放', () => {
    const runtime = readFileSync(new URL('../rightbar/market-state/market-action-runtime.ts', HERE), 'utf8');

    expect(runtime).toContain('setMarketPending');
    expect(runtime).toContain('holdAddPending');
    expect(runtime).toContain('dropAddPending');
    const late = readFileSync(new URL('../rightbar/market-detail/market-add-task-late.ts', HERE), 'utf8');
    expect(late).toContain('pendingBuilds');
  });

  it('★ 后台运行：安装中切到后台只隐藏，任务继续；结果屏一关才是结束任务', () => {
    const task = read('add/AddModuleTaskView.tsx');

    expect(task).toContain("task.phase === 'installing'");
    expect(task).toContain("panels.market.add.backgroundToast");
    expect(task).toContain("panels.market.add.background");
    expect(task).toContain('clearMarketAddTask()');
  });
});
