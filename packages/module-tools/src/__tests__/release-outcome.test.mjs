import { describe, expect, it } from 'vitest';
import {
  RELEASE_EXIT_NEEDS_USER,
  RELEASE_EXIT_RESUMABLE,
  needsUserOutcomeOf,
  releaseOutcomeOf,
} from '@dsh-workbench/shared/contract/protocol/release-outcome';
import { NeedsUser, ResumableError } from '../release/release-util.mjs';

describe('release 生产者输出 → core 协议解码往返', () => {
  it('NeedsUser 的真实 toJSON 与 target 包装被同一解码器认回', () => {
    const error = new NeedsUser('changelog', '缺更新日志', 'pnpm run release', { target: 'team', version: '1.2.0' });
    const wire = JSON.stringify(needsUserOutcomeOf(error.toJSON(), error.extra.target));
    const outcome = releaseOutcomeOf(RELEASE_EXIT_NEEDS_USER, JSON.parse(wire));

    expect(outcome.kind).toBe('needs-user');
    if (outcome.kind !== 'needs-user') return;
    expect(outcome.needs).toEqual({
      step: 'changelog',
      text: '缺更新日志',
      command: 'pnpm run release',
      target: 'team',
      version: '1.2.0',
    });
  });

  it('ResumableError 的退出码与 toJSON 走同一份协议', () => {
    const error = new ResumableError('发布在第 index 步中断：断网', {
      unit: 'demo',
      target: 'market',
      version: '1.0.0',
      phase: 'index',
      branch: 'main',
    });
    expect(error.code).toBe(RELEASE_EXIT_RESUMABLE);
    const wire = JSON.stringify(error.toJSON());
    const outcome = releaseOutcomeOf(error.code, JSON.parse(wire));

    expect(outcome.kind).toBe('resumable');
    if (outcome.kind !== 'resumable') return;
    expect(outcome.payload.text).toBe('发布在第 index 步中断：断网');
    expect(outcome.resume).toEqual({ unit: 'demo', target: 'market', version: '1.0.0', phase: 'index', branch: 'main' });
  });

  it('release-report 形状的 summary 经 exit 0 解码为 typed done 载荷', () => {
    const summary = {
      ok: true,
      target: 'market',
      name: '@dsh-workbench/module-demo',
      version: '1.2.0',
      changes: ['新增卡片'],
      install: 'dsh plugin add @dsh-workbench/module-demo@1.2.0',
      market: { url: 'https://github.com/acme/market', branch: 'main', commit: 'abc1234', entry: 'demo@1.2.0' },
      changelog: { action: 'written', version: '1.2.0' },
      labels: ['演示'],
      category: '演示',
    };
    const outcome = releaseOutcomeOf(0, JSON.parse(JSON.stringify(summary)));

    expect(outcome.kind).toBe('done');
    if (outcome.kind !== 'done') return;
    expect(outcome.payload).toEqual(summary);
  });
});
