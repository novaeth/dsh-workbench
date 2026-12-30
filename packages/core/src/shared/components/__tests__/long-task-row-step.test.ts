import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { LongTaskSnapshot, LongTaskStage, ShellLongTaskRow } from '@dsh-workbench/shared';
import {
  longTaskHandledIntentOf,
  longTaskRecheckIntentOf,
} from '../../hooks/data/use-long-task-actions';

const HERE = new URL('../long-task/', import.meta.url);
const read = (name: string): string =>
  readFileSync(new URL(name, HERE), 'utf8').replaceAll('\r\n', '\n');

const VIEW = read('SchemaLongTaskView.tsx');
const HOOK = read('../../hooks/data/use-long-task-actions.ts');
const STORE = read('../../hooks/data/long-task-action-store.ts');
const INTERVENTION = read('long-task-intervention.ts');
const AT = '2026-12-01T10:00:00+08:00';

interface StageSeed {
  readonly id?: string;
  readonly resumable?: boolean;
  readonly intervention?: LongTaskStage['intervention'];
  readonly wait?: LongTaskStage['wait'];
}

function stageOf(seed: StageSeed = {}): LongTaskStage {
  return {
    id: seed.id ?? 'login',
    title: '等你登录',
    state: 'waiting',
    attempt: 1,
    progress: { done: 0, total: 1 },
    events: [],
    artifacts: [],
    links: [],
    children: [],
    ...(seed.resumable === undefined ? {} : { resumable: seed.resumable }),
    ...(seed.intervention === undefined ? {} : { intervention: seed.intervention }),
    ...(seed.wait === undefined ? {} : { wait: seed.wait }),
  };
}

const WAIT: NonNullable<LongTaskStage['wait']> = {
  mode: 'auto',
  timedOut: false,
  checking: false,
  checks: 0,
  since: AT,
  idleSince: AT,
  timeoutMs: 10_000,
};

function rowOf(stages: readonly LongTaskStage[]): ShellLongTaskRow {
  const snapshot: LongTaskSnapshot = {
    id: 'run-1',
    key: 'release',
    workspace: '/repo',
    target: '发布 1.5.7',
    status: 'needs-human',
    progress: { done: 0, total: 1 },
    stages,
    startedAt: AT,
    at: AT,
    seen: false,
  };
  return {
    unit: 'unit',
    id: 'run-1',
    workspace: '/repo',
    target: '发布 1.5.7',
    status: 'needs-human',
    progress: { done: 0, total: 1 },
    startedAt: AT,
    at: AT,
    seen: false,
    stoppable: true,
    snapshot,
  };
}

describe('长任务行：第二行的当前阶段', () => {
  it('★★ 活着、已停止、失败都带上当前阶段；失败行让人一眼看出挂在哪一步', () => {
    expect(VIEW).toContain('const step =');
    expect(VIEW).toContain('live || row.status === \'stopped\' || row.status === \'failed\'');
    expect(VIEW).toContain('? row.current');
  });

  it('★★ 只有动作、没有字段的干预在行里直接给按钮；要填回执的才进详情', () => {
    expect(VIEW).toContain('(intervention.fields ?? []).length > 0');
    expect(VIEW).toContain('{ ...intervention, hint: undefined }');
  });

  it('★ ok 行不编一个「当前步骤」出来', () => {
    expect(VIEW).not.toContain("row.status === 'ok' ? row.current");
  });
});

describe('「我已处理」的 intent：有等待且不要回执才发 confirm', () => {
  it('★★ 等待节点没有 fields → confirm（直接恢复）', () => {
    const stage = stageOf({
      wait: WAIT,
      intervention: { title: '等你登录', hint: '登录后点「我已处理」' },
    });
    const row = rowOf([stage]);
    expect(longTaskRecheckIntentOf(row, 'login')).toBe('confirm');
    expect(longTaskHandledIntentOf(stage)).toBe('confirm');
  });

  it('★★ 等待节点要回执 → check；阶段树按同一判定不画确认钮', () => {
    const stage = stageOf({
      wait: { ...WAIT, mode: 'manual' },
      intervention: {
        title: '交回执',
        fields: [{ key: 'code', label: '验证码', required: true }],
      },
    });
    const row = rowOf([stage]);
    expect(longTaskRecheckIntentOf(row, 'login')).toBe('check');
    expect(longTaskHandledIntentOf(stage)).toBeNull();
  });

  it('★★ 没有 wait 的旧节点 → 缺省 check；找不到这一步也回 check', () => {
    const old = stageOf({
      id: 'old',
      resumable: true,
      intervention: { title: '等你登录', hint: '登录后点「我已处理」' },
    });
    const oldFields = stageOf({
      id: 'old-fields',
      resumable: true,
      intervention: { title: '交回执', fields: [{ key: 'code', label: '验证码', required: true }] },
    });
    const row = rowOf([old, oldFields]);
    expect(longTaskRecheckIntentOf(row, 'old')).toBe('check');
    expect(longTaskRecheckIntentOf(row, 'old-fields')).toBe('check');
    expect(longTaskRecheckIntentOf(row, 'nope')).toBe('check');
    expect(longTaskHandledIntentOf(old)).toBe('check');
    expect(longTaskHandledIntentOf(oldFields)).toBe('check');
  });

  it('★★ 判定只有一份：发送点与阶段树都从这里取，带 fields 的等待不画确认钮', () => {
    expect(STORE).toContain('export function longTaskHandledIntentOf');
    expect(STORE).toContain('intent: longTaskRecheckIntentOf(row, stageId)');
    expect(HOOK).toContain("} from './long-task-action-store';");
    expect(INTERVENTION).toContain('longTaskHandledIntentOf(stage) !== null');
    expect(INTERVENTION).toContain('longTaskHandledIntentOf');
  });
});
