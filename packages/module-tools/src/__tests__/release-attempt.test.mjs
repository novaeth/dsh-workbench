import { describe, expect, it } from 'vitest';
import {
  Stage,
  createReleaseAttempt,
  failureOutcomeOf,
  needsRegistryProbeOf,
} from '../../../../scripts/release-attempt.mjs';

const NOW = '2026-12-30T12:00:00.000Z';

describe('createReleaseAttempt', () => {
  it('默认停在新一次发布的起点：preflight、没有版本、不是续跑、没建过发布产物', () => {
    const attempt = createReleaseAttempt();
    expect(attempt.snapshot()).toEqual({
      stage: Stage.PREFLIGHT,
      fromVersion: '',
      targetVersion: '',
      resumed: false,
    });
    expect(attempt.artifactBuilt).toBe(false);
  });

  it('begin / resume / enter 只改各自的字段，snapshot 是副本', () => {
    const attempt = createReleaseAttempt();
    attempt.begin({ fromVersion: '1.0.0', targetVersion: '1.1.0' });
    attempt.resume();
    attempt.enter(Stage.SYNC);
    const snap = attempt.snapshot();
    expect(snap).toEqual({
      stage: Stage.SYNC,
      fromVersion: '1.0.0',
      targetVersion: '1.1.0',
      resumed: true,
    });
    snap.stage = Stage.DONE;
    snap.targetVersion = '9.9.9';
    expect(attempt.snapshot()).toEqual({
      stage: Stage.SYNC,
      fromVersion: '1.0.0',
      targetVersion: '1.1.0',
      resumed: true,
    });
  });

  it('artifactBuilt 由 mark / clear 两个动作翻转', () => {
    const attempt = createReleaseAttempt();
    attempt.markArtifactBuilt();
    expect(attempt.artifactBuilt).toBe(true);
    attempt.markArtifactBuilt();
    expect(attempt.artifactBuilt).toBe(true);
    attempt.clearArtifactBuilt();
    expect(attempt.artifactBuilt).toBe(false);
  });
});

describe('needsRegistryProbeOf', () => {
  const run = (overrides = {}) => ({
    stage: Stage.PREFLIGHT,
    fromVersion: '1.0.0',
    targetVersion: '1.1.0',
    resumed: false,
    ...overrides,
  });

  it('还没进 execute（没有目标版本）：不查 registry', () => {
    expect(needsRegistryProbeOf(run({ targetVersion: '', resumed: true }))).toBe(false);
    expect(needsRegistryProbeOf(run({ targetVersion: '', stage: Stage.PUBLISH }))).toBe(false);
  });

  it('发布前四个 stage 的首次执行：不查 registry', () => {
    for (const stage of [Stage.PREFLIGHT, Stage.SYNC, Stage.BUILD, Stage.REHEARSAL]) {
      expect(needsRegistryProbeOf(run({ stage }))).toBe(false);
    }
  });

  it('发布前四个 stage 但这次是续跑：查 registry', () => {
    for (const stage of [Stage.PREFLIGHT, Stage.SYNC, Stage.BUILD, Stage.REHEARSAL]) {
      expect(needsRegistryProbeOf(run({ stage, resumed: true }))).toBe(true);
    }
  });

  it('已经过了 publish 闸（publish / docs / git / done）：一律查 registry', () => {
    for (const stage of [Stage.PUBLISH, Stage.DOCS, Stage.GIT, Stage.DONE]) {
      expect(needsRegistryProbeOf(run({ stage }))).toBe(true);
      expect(needsRegistryProbeOf(run({ stage, resumed: true }))).toBe(true);
    }
  });
});

describe('failureOutcomeOf', () => {
  const run = (overrides = {}) => ({
    stage: Stage.PUBLISH,
    fromVersion: '1.0.0',
    targetVersion: '1.1.0',
    resumed: false,
    ...overrides,
  });
  const ask = (overrides = {}) => ({
    message: 'boom',
    fallbackVersion: '1.0.0',
    progress: null,
    probeFailed: false,
    now: NOW,
    ...overrides,
  });

  it('还没进 execute（没有目标版本）：untouched，不写现场也不回滚', () => {
    expect(failureOutcomeOf(run({ targetVersion: '' }), ask())).toEqual({ kind: 'untouched' });
  });

  it('查 registry 失败：unverified，现场写空清单，原因带上「无法确认 registry 状态」', () => {
    const outcome = failureOutcomeOf(
      run(),
      ask({ probeFailed: true, fallbackVersion: '1.0.0-rc.0' }),
    );
    expect(outcome).toEqual({
      kind: 'unverified',
      targetVersion: '1.1.0',
      fallbackVersion: '1.0.0-rc.0',
      state: {
        fromVersion: '1.0.0',
        targetVersion: '1.1.0',
        published: [],
        remaining: [],
        reason: 'boom（无法确认 registry 状态）',
        updatedAt: NOW,
      },
    });
  });

  it('没查 registry（progress 为 null）：rollback 到 fallbackVersion', () => {
    expect(failureOutcomeOf(run({ stage: Stage.REHEARSAL }), ask())).toEqual({
      kind: 'rollback',
      targetVersion: '1.1.0',
      fallbackVersion: '1.0.0',
    });
  });

  it('progress 为 undefined 也按「没有任何包」回滚', () => {
    expect(failureOutcomeOf(run(), ask({ progress: undefined }))).toEqual({
      kind: 'rollback',
      targetVersion: '1.1.0',
      fallbackVersion: '1.0.0',
    });
  });

  it('registry 上没有任何包（published 为空）：rollback', () => {
    const progress = { packages: ['a', 'b'], published: [], tarballsPending: [], pending: ['a', 'b'] };
    expect(failureOutcomeOf(run(), ask({ progress }))).toEqual({
      kind: 'rollback',
      targetVersion: '1.1.0',
      fallbackVersion: '1.0.0',
    });
  });

  it('发了一部分：partial，现场带上已发布 / 未发布名单与原始原因', () => {
    const progress = { packages: ['a', 'b'], published: ['a'], tarballsPending: [], pending: ['b'] };
    const outcome = failureOutcomeOf(run(), ask({ progress, fallbackVersion: '1.0.0' }));
    expect(outcome).toEqual({
      kind: 'partial',
      targetVersion: '1.1.0',
      fallbackVersion: '1.0.0',
      published: ['a'],
      pending: ['b'],
      state: {
        fromVersion: '1.0.0',
        targetVersion: '1.1.0',
        published: ['a'],
        remaining: ['b'],
        reason: 'boom',
        updatedAt: NOW,
      },
    });
  });

  it('全部包都已就位（pending 为空）：finish-only，只收尾', () => {
    const progress = { packages: ['a', 'b'], published: ['a', 'b'], tarballsPending: [], pending: [] };
    const outcome = failureOutcomeOf(run(), ask({ progress }));
    expect(outcome.kind).toBe('finish-only');
    expect(outcome.published).toEqual(['a', 'b']);
    expect(outcome.pending).toEqual([]);
    expect(outcome.state).toEqual({
      fromVersion: '1.0.0',
      targetVersion: '1.1.0',
      published: ['a', 'b'],
      remaining: [],
      reason: 'boom',
      updatedAt: NOW,
    });
  });

  it('状态里的 fromVersion 原样取自这次尝试的起点（与 fallbackVersion 可以不同）', () => {
    const progress = { packages: ['a'], published: ['a'], tarballsPending: [], pending: [] };
    const outcome = failureOutcomeOf(
      run({ fromVersion: '' }),
      ask({ progress, fallbackVersion: '0.9.0' }),
    );
    expect(outcome.state.fromVersion).toBe('');
    expect(outcome.fallbackVersion).toBe('0.9.0');
  });
});
