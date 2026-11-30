import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string =>
  readFileSync(new URL(name, HERE), 'utf8').replaceAll('\r\n', '\n');

const STEP = read('LongTaskStep.tsx');
const RIGHTBAR = read('Rightbar.tsx');
const BREADCRUMBS = read('Breadcrumbs.tsx');

describe('右列里的一格长任务详情：long-task:<unit>:<id>', () => {
  it('★★ 工作台自己接住这个前缀，早于模块的步骤认领', () => {
    const branch = RIGHTBAR.indexOf('longTaskStepRefOf(top.kind)');
    const owner = RIGHTBAR.indexOf('board.stepOwner(top.kind)');
    expect(branch).toBeGreaterThan(-1);
    expect(owner).toBeGreaterThan(-1);
    expect(branch).toBeLessThan(owner);
    expect(RIGHTBAR).toContain("onBack: () => onNavigate({ kind: 'board' })");
  });

  it('★★ 面包屑叫「长任务详情」，不是未知步骤', () => {
    expect(BREADCRUMBS).toContain('longTaskStepRefOf(step.kind) !== null');
    expect(BREADCRUMBS).toContain("t('longTask.detail.title')");
  });

  it('★★ 数据走全局长任务那一份，读写共用同一条轮询；渲染的是详情那一面', () => {
    expect(STEP).toContain('useShellLongTasks()');
    expect(STEP).toContain('variant: \'detail\'');
    expect(STEP).toContain('...longTaskHandlers(wiring, t)');
    expect(STEP).toContain('longTaskStepRefOf(kind)');
  });

  it('★ 找不到那一趟就说清楚，并给一条回去的路', () => {
    expect(STEP).toContain("t('longTask.detail.gone')");
    expect(STEP).toContain("t('longTask.detail.back')");
  });
});
