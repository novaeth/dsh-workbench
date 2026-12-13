import { describe, expect, it } from 'vitest';
import type { MarketProgress } from '../market-display';
import { progressAttemptText, progressLabelOf, progressStepText } from '../market-progress-text';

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

  it('单步计划不显示 0/1，只显示阶段', () => {
    expect(progressStepText(t, { kind: 'steps', done: 0, total: 1, stage: 'execute', at: 1 })).toBe(
      'panels.market.stage.execute',
    );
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
