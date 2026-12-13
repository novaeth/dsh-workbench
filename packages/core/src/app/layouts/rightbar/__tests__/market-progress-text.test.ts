import { describe, expect, it } from 'vitest';
import type { MarketProgress } from '../market-display';
import {
  progressAttemptText,
  progressCategoryLabel,
  progressCategoryOf,
  progressCategoryOrderOf,
  progressCategoryStepText,
  progressCategoryText,
  progressLabelOf,
  progressRowStepText,
  progressStepText,
} from '../market-progress-text';

const t = ((key: string, options?: Record<string, string>) =>
  options === undefined ? key : `${key}:${Object.values(options).join(',')}`) as never;

const progress = (over: Partial<MarketProgress>): MarketProgress => ({
  requestId: 'r1',
  kind: 'installing',
  phase: 'working',
  slow: false,
  ...over,
});

describe('市场进度文案', () => {
  it('多步计划写 done/total 和阶段词', () => {
    expect(
      progressStepText(t, { kind: 'steps', done: 2, total: 6, stage: 'execute', at: 1 }),
    ).toBe('panels.market.stepCount:3,6 · panels.market.stage.execute');
  });

  it('单步计划也写 1/1，不把步骤藏掉', () => {
    expect(progressStepText(t, { kind: 'steps', done: 0, total: 1, stage: 'execute', at: 1 })).toBe(
      'panels.market.stepCount:1,1 · panels.market.stage.execute',
    );
  });

  it('★ 跨计划累加步数时只写步数和当前动作', () => {
    expect(
      progressStepText(t, {
        kind: 'steps',
        done: 7,
        total: 14,
        stage: 'execute',
        action: 'install-deps',
        source: 'plugin-install',
        at: 1,
      }),
    ).toBe('panels.market.stepCount:8,14 · panels.market.action.installDeps');
    const step = { kind: 'steps' as const, done: 7, total: 14, source: 'plugin-install', at: 1 };
    expect(progressLabelOf(t, progress({ kind: 'installing', step }))).toBe('panels.market.installing');
  });

  it('★ 大类：插件安装按 4 个大类走，标签分开', () => {
    const step = { kind: 'steps' as const, done: 2, total: 7, source: 'plugin-install', at: 1 };
    expect(progressCategoryOf({ ...step, category: 'prepare' })).toBe('prepare');
    expect(progressCategoryText(t, { ...step, category: 'install' })).toBe(
      'panels.market.category.installing.install',
    );
    expect(progressCategoryStepText(t, { ...step, category: 'wire' })).toBe(
      'panels.market.stepCount:3,4 · panels.market.category.installing.wire',
    );
    expect(progressCategoryLabel(t, 'finish', 'installing')).toBe(
      'panels.market.category.installing.finish',
    );
    expect(progressCategoryOrderOf('removing')).toEqual(['prepare', 'finish']);
    expect(
      progressCategoryStepText(t, { ...step, category: 'prepare' }, 'removing'),
    ).toBe('panels.market.stepCount:1,2 · panels.market.category.removing.prepare');
    expect(
      progressCategoryStepText(t, { ...step, category: 'finish' }, 'removing'),
    ).toBe('panels.market.stepCount:2,2 · panels.market.category.removing.finish');
  });

  it('★ 模块行：按操作类型取大类，没有进度返回 null', () => {
    const step = { kind: 'steps' as const, done: 2, total: 7, category: 'wire' as const, at: 1 };
    expect(progressRowStepText(t, progress({ kind: 'installing', step }))).toBe(
      'panels.market.stepCount:3,4 · panels.market.category.installing.wire',
    );
    expect(
      progressRowStepText(
        t,
        progress({ kind: 'removing', step: { ...step, category: 'finish' as const } }),
      ),
    ).toBe('panels.market.stepCount:2,2 · panels.market.category.removing.finish');
    expect(progressRowStepText(t, undefined)).toBeNull();
  });

  it('大类：没有显式分类时按 stage/action 兜底', () => {
    expect(
      progressCategoryOf({ kind: 'steps', done: 0, total: 2, stage: 'execute', action: 'install-deps', at: 1 }),
    ).toBe('install');
    expect(
      progressCategoryOf({ kind: 'steps', done: 0, total: 2, stage: 'link', action: 'link', at: 1 }),
    ).toBe('wire');
    expect(progressCategoryText(t, { kind: 'steps', done: 0, total: 2, stage: 'execute', at: 1 })).toBeNull();
  });

  it('没有阶段词就只显示数字；没有进度返回 null', () => {
    expect(progressStepText(t, { kind: 'steps', done: 1, total: 3, at: 1 })).toBe(
      'panels.market.stepCount:2,3',
    );
    expect(progressStepText(t, undefined)).toBeNull();
  });

  it('★ 当前动作优先于粗阶段', () => {
    expect(
      progressStepText(t, {
        kind: 'steps',
        done: 2,
        total: 6,
        stage: 'execute',
        action: 'install-deps',
        at: 1,
      }),
    ).toBe('panels.market.stepCount:3,6 · panels.market.action.installDeps');
    expect(
      progressStepText(t, {
        kind: 'steps',
        done: 2,
        total: 6,
        stage: 'execute',
        action: 'remove-deps',
        at: 1,
      }),
    ).toBe('panels.market.stepCount:3,6 · panels.market.action.removeDeps');
  });

  it('★ 落地确认阶段继续显示动作本身，不切成确认文案', () => {
    expect(progressLabelOf(t, progress({ kind: 'removing', phase: 'awaiting-landing' }))).toBe(
      'panels.market.uninstalling',
    );
    expect(progressLabelOf(t, progress({ kind: 'updating', phase: 'confirming' }))).toBe(
      'panels.market.updating',
    );
  });

  it('落地确认只在真的重试时显示尝试次数，第 1 次不显示', () => {
    expect(progressAttemptText(t, progress({ phase: 'awaiting-landing', attempts: 2 }))).toBe(
      'panels.market.confirmAttempt:2',
    );
    expect(progressAttemptText(t, progress({ phase: 'awaiting-landing', attempts: 1 }))).toBeNull();
    expect(progressAttemptText(t, progress({ phase: 'working', attempts: 2 }))).toBeNull();
    expect(progressAttemptText(t, progress({}))).toBeNull();
  });
});
