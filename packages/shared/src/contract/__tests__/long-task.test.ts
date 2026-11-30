import { describe, expect, it } from 'vitest';
import {
  answerRouteOf,
  longTaskDot,
  longTaskIsLive,
  longTaskPollMs,
  longTaskPlanStepsOf,
  longTaskPlanTotalOf,
  longTaskProgressIsValid,
  longTaskProgressPercent,
  longTaskRunsOf,
  longTaskStopPress,
  LONG_TASK_GROUP_ORDER,
  LONG_TASK_HEADLINE_MAX,
  LONG_TASK_INTERVENTION_HINT_MAX,
  LONG_TASK_INTERVENTION_TITLE_MAX,
  LONG_TASK_WHY_MAX,
  LONG_TASK_STEP_PREFIX,
  longTaskGroupOf,
  longTaskStepKind,
  longTaskStepRefOf,
  longTaskStateTone,
  longTaskTrailOf,
  longTaskStopStage,
  LONG_TASK_STOP_ARM_MS,
  recheckRouteOf,
  runsRouteOf,
  stopRouteOf,
} from '../long-task.js';

describe('runsRouteOf', () => {
  it('★ 事实名 = 路由名（三处同一个来源，改一处不可能漏另一处）', () => {
    expect(runsRouteOf('inventory')).toBe('inventory/runs');
    expect(runsRouteOf('issues')).toBe('issues/runs');
  });
});

describe('stopRouteOf（停止那条写路由）', () => {
  it('★ 就是读路由 + `/stop`（读口与写口同一个单元名，不另造一套命名）', () => {
    expect(stopRouteOf('inventory')).toBe('inventory/runs/stop');
    expect(stopRouteOf('issues')).toBe('issues/runs/stop');
    expect(stopRouteOf('inventory')).toBe(`${runsRouteOf('inventory')}/stop`);
  });
});

describe('recheckRouteOf（「我处理完了」那条写路由）', () => {
  it('★ 就是读路由 + `/recheck`', () => {
    expect(recheckRouteOf('inventory')).toBe('inventory/runs/recheck');
    expect(recheckRouteOf('inventory')).toBe(`${runsRouteOf('inventory')}/recheck`);
  });
});

describe('answerRouteOf（结构化回执那条写路由）', () => {
  it('★ 就是读路由 + `/answer`（与 stop / recheck 同一套命名）', () => {
    expect(answerRouteOf('inventory')).toBe('inventory/runs/answer');
    expect(answerRouteOf('inventory')).toBe(`${runsRouteOf('inventory')}/answer`);
    expect(answerRouteOf('inventory')).not.toBe(recheckRouteOf('inventory'));
  });
});

describe('longTaskDot', () => {
  it('★ 三个"还在等"的状态都转圈：等编排、等你处理、等你登录是同一个信号', () => {
    expect(longTaskDot('running')).toBe('ongoing');
    expect(longTaskDot('needs-human')).toBe('ongoing');
    expect(longTaskDot('needs-login')).toBe('ongoing');
    expect(longTaskDot('ok')).toBe('done');
    expect(longTaskDot('failed')).toBe('error');
  });

  it('★ 用户按停的那一趟是灰点：不是成功、不是出错，落进 idle', () => {
    expect(longTaskDot('stopped')).toBe('idle');
  });
});

describe('longTaskStateTone（状态词那颗标签的色档）', () => {
  it('★ 六态六档：要人处理的最响，在跑其次，失败用错误色，完成用成功色，按停只剩灰', () => {
    expect(longTaskStateTone('needs-human')).toBe('warning');
    expect(longTaskStateTone('needs-login')).toBe('warning');
    expect(longTaskStateTone('running')).toBe('info');
    expect(longTaskStateTone('failed')).toBe('danger');
    expect(longTaskStateTone('ok')).toBe('success');
    expect(longTaskStateTone('stopped')).toBe('quiet');
  });
});

describe('longTaskGroupOf（列表里的四组）', () => {
  it('★ 六态四组：要人处理的两条同组，失败进「出问题」，成功与按停进「刚结束」', () => {
    expect(longTaskGroupOf('needs-human')).toBe('needs');
    expect(longTaskGroupOf('needs-login')).toBe('needs');
    expect(longTaskGroupOf('running')).toBe('running');
    expect(longTaskGroupOf('failed')).toBe('problem');
    expect(longTaskGroupOf('ok')).toBe('settled');
    expect(longTaskGroupOf('stopped')).toBe('settled');
  });

  it('★ 组顺序按紧迫度：需要你 → 进行中 → 出问题 → 刚结束', () => {
    expect(LONG_TASK_GROUP_ORDER).toEqual(['needs', 'running', 'problem', 'settled']);
  });
});

describe('longTaskTrailOf（右列那一个指标）', () => {
  const NOW = Date.parse('2026-11-30T08:00:00.000Z');
  const ago = (ms: number): string => new Date(NOW - ms).toISOString();

  it('★★ 在跑：右列只放时间（已跑），进度不进右列', () => {
    expect(longTaskTrailOf({ status: 'running', startedAt: ago(60_000) }, NOW)).toEqual({
      kind: 'running',
      ms: 60_000,
    });
    expect(longTaskTrailOf({ status: 'running', startedAt: ago(90_000) }, NOW)).toEqual({
      kind: 'running',
      ms: 90_000,
    });
  });

  it('★★ 要人处理：从最近一次更新起算；`at` 缺失退回开始时间', () => {
    expect(
      longTaskTrailOf({ status: 'needs-human', at: ago(120_000), startedAt: ago(600_000) }, NOW),
    ).toEqual({ kind: 'waiting', ms: 120_000 });
    expect(longTaskTrailOf({ status: 'needs-login', startedAt: ago(30_000) }, NOW)).toEqual({
      kind: 'waiting',
      ms: 30_000,
    });
  });

  it('★★ 结束的：给「多久以前」，不再给耗时', () => {
    expect(
      longTaskTrailOf({ status: 'failed', at: ago(5_000), startedAt: ago(600_000) }, NOW),
    ).toEqual({ kind: 'ago', ms: 5_000 });
    expect(longTaskTrailOf({ status: 'ok', at: ago(1) }, NOW)).toEqual({ kind: 'ago', ms: 1 });
  });

  it('★ 时间戳缺失 / 非法 / 落在未来 / 基准非法：一律留空', () => {
    expect(longTaskTrailOf({ status: 'running' }, NOW)).toBeNull();
    expect(longTaskTrailOf({ status: 'failed' }, NOW)).toBeNull();
    expect(longTaskTrailOf({ status: 'failed', at: 'not-a-date' }, NOW)).toBeNull();
    expect(longTaskTrailOf({ status: 'ok', at: new Date(NOW + 60_000).toISOString() }, NOW)).toBeNull();
    expect(longTaskTrailOf({ status: 'ok', at: ago(1) }, Number.NaN)).toBeNull();
  });
});

describe('longTaskStepKind / longTaskStepRefOf（右列详情那一格）', () => {
  it('★★ 拼得回、拆得开；id 里带冒号也不丢', () => {
    expect(longTaskStepKind('inventory', 'run-1')).toBe('long-task:inventory:run-1');
    expect(longTaskStepRefOf('long-task:inventory:run-1')).toEqual({ unit: 'inventory', id: 'run-1' });
    expect(longTaskStepRefOf('long-task:inventory:a:b')).toEqual({ unit: 'inventory', id: 'a:b' });
  });

  it('★ 不是长任务的 kind 一律 null', () => {
    expect(longTaskStepRefOf('board')).toBeNull();
    expect(longTaskStepRefOf('long-task:')).toBeNull();
    expect(longTaskStepRefOf('long-task:inventory')).toBeNull();
    expect(longTaskStepRefOf('long-task::run-1')).toBeNull();
    expect(LONG_TASK_STEP_PREFIX).toBe('long-task:');
  });
});

describe('长任务的文案上限', () => {
  it('★ 四项上限：标题 80 / 干预标题 60 / 提示 120 / 原因 300', () => {
    expect(LONG_TASK_HEADLINE_MAX).toBe(80);
    expect(LONG_TASK_INTERVENTION_TITLE_MAX).toBe(60);
    expect(LONG_TASK_INTERVENTION_HINT_MAX).toBe(120);
    expect(LONG_TASK_WHY_MAX).toBe(300);
  });
});

describe('longTaskIsLive（调用点判「还在跑」用的那个谓词）', () => {
  it('★ 只认 running / needs-human / needs-login —— 与 longTaskDot 的 ongoing 同一口径', () => {
    for (const status of ['running', 'needs-human', 'needs-login', 'ok', 'failed', 'stopped'] as const) {
      expect(longTaskIsLive(status)).toBe(longTaskDot(status) === 'ongoing');
    }
  });

  it('★ 等人工与旧的等登录都还能停（两颗状态点同一档）', () => {
    expect(longTaskIsLive('needs-human')).toBe(true);
    expect(longTaskIsLive('needs-login')).toBe(true);
  });

  it('★ 结束的三态（成功 / 失败 / 用户按停）都不是"在跑"', () => {
    expect(longTaskIsLive('ok')).toBe(false);
    expect(longTaskIsLive('failed')).toBe(false);
    expect(longTaskIsLive('stopped')).toBe(false);
  });
});

describe('longTaskStopStage / longTaskStopPress（两按：第一次上膛，第二次才真发）', () => {
  it('★ 三档：没上膛 / 上了膛 / 请求在飞；在飞压过一切', () => {
    expect(longTaskStopStage({ armed: false, busy: false })).toBe('idle');
    expect(longTaskStopStage({ armed: true, busy: false })).toBe('armed');
    expect(longTaskStopStage({ armed: false, busy: true })).toBe('busy');
    expect(longTaskStopStage({ armed: true, busy: true })).toBe('busy');
  });

  it('★ 按一下该干什么：idle → arm、armed → fire、busy → ignore（在飞时按不动）', () => {
    expect(longTaskStopPress('idle')).toBe('arm');
    expect(longTaskStopPress('armed')).toBe('fire');
    expect(longTaskStopPress('busy')).toBe('ignore');
  });

  it('★ 上膛时限照 dsh：3 秒自己落膛', () => {
    expect(LONG_TASK_STOP_ARM_MS).toBe(3000);
  });
});

describe('longTaskRunsOf（这一读交回的"当前那些趟"）', () => {
  const runs = [{ id: 'run-1', target: 'test', status: 'running' }];

  it('读到了 → 原样交出（套件自己投影的形状，外壳不裁剪）', () => {
    expect(longTaskRunsOf({ phase: 'ready', value: { runs } })).toEqual(runs);
  });

  it('★ 重取期间（`phase` 转 loading、但 `value` 还留着）→ **仍然交出那一份**', () => {
    expect(longTaskRunsOf({ phase: 'loading', value: { runs } })).toEqual(runs);
    expect(longTaskRunsOf({ phase: 'error', value: { runs } })).toEqual(runs);
  });

  it('还没读到过 / 读回来是空的 → 空数组（界面据此不画那一行）', () => {
    expect(longTaskRunsOf({})).toEqual([]);
    expect(longTaskRunsOf({ value: { runs: [] } })).toEqual([]);
  });
});



describe('longTaskPlanTotalOf / longTaskPlanStepsOf：两种写法都认', () => {
  it('★★ 步骤表按长度算，只给个数按它算；非法当没有计划', () => {
    expect(longTaskPlanTotalOf({ steps: [{ id: 'a' }, { id: 'b' }] })).toBe(2);
    expect(longTaskPlanTotalOf({ total: 5 })).toBe(5);
    expect(longTaskPlanTotalOf({ total: 0 })).toBe(0);
    expect(longTaskPlanTotalOf({ total: -2 })).toBe(0);
    expect(longTaskPlanTotalOf({ total: Number.NaN })).toBe(0);
    expect(longTaskPlanTotalOf({ steps: [] })).toBe(0);
  });

  it('★ 只给个数时列不出步骤（回空表）', () => {
    expect(longTaskPlanStepsOf({ total: 3 })).toEqual([]);
    expect(longTaskPlanStepsOf({ steps: [{ id: 'a', title: '合并' }] })).toEqual([{ id: 'a', title: '合并' }]);
  });
});

describe('longTaskProgressIsValid / longTaskProgressPercent：合法才画条', () => {
  it('★★ 两个有限数、total > 0、done 落在 [0, total] 才算合法', () => {
    expect(longTaskProgressIsValid({ done: 0, total: 3 })).toBe(true);
    expect(longTaskProgressIsValid({ done: 3, total: 3 })).toBe(true);
    expect(longTaskProgressIsValid({ done: 0, total: 0 })).toBe(false);
    expect(longTaskProgressIsValid({ done: 1, total: -3 })).toBe(false);
    expect(longTaskProgressIsValid({ done: -1, total: 3 })).toBe(false);
    expect(longTaskProgressIsValid({ done: 4, total: 3 })).toBe(false);
    expect(longTaskProgressIsValid({ done: Number.NaN, total: 3 })).toBe(false);
    expect(longTaskProgressIsValid({ done: 1, total: Number.POSITIVE_INFINITY })).toBe(false);
  });

  it('★★ 百分比：没给或非法回 null，合法按 done/total 算', () => {
    expect(longTaskProgressPercent(undefined)).toBeNull();
    expect(longTaskProgressPercent({ done: 9, total: 0 })).toBeNull();
    expect(longTaskProgressPercent({ done: 1, total: 4 })).toBe(25);
    expect(longTaskProgressPercent({ done: 4, total: 4 })).toBe(100);
  });
});

describe('longTaskPollMs（轮询两档：运行中要快，全收尾了也要问）', () => {
  it('还在跑 → 快档（进度要跟手）', () => {
    expect(longTaskPollMs(true)).toBe(1500);
  });

  it('★ 都收尾了 → **慢档但不停**（停了之后"别人起了一趟"就只剩推送那一条路）', () => {
    expect(longTaskPollMs(false)).toBe(10_000);
    expect(longTaskPollMs(false)).toBeLessThan(Number.POSITIVE_INFINITY);
  });

  it('调用方钉了值就用它（测试 / 特殊界面）', () => {
    expect(longTaskPollMs(true, 50)).toBe(50);
    expect(longTaskPollMs(false, 50)).toBe(50);
  });
});
