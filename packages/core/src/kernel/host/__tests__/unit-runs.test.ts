import { describe, expect, it } from 'vitest';
import { answerRouteOf, recheckRouteOf, runsRouteOf, seenRouteOf, stopRouteOf } from '@dsh-workbench/shared/host';
import type { LongTaskStage, UnitMountResult } from '@dsh-workbench/shared/host';
import { withRunsRoute } from '../unit-runs';
import { facadeOf, snapshotOf, stageOf } from '../../../shared/api/host/__tests__/long-task-fixtures';

function mountResult(): UnitMountResult {
  return {
    routes: { 'unit/ping': () => ({ ok: true }) },
    registerTools: () => [],
  };
}

function actionOf(result: UnitMountResult, resource: string): (payload: unknown) => unknown {
  const action = (result.actions ?? []).find((item) => item.resource === resource);
  if (action === undefined) throw new Error('没有 ' + resource + ' 这条动作');
  return action.handle;
}

function waitingOf(over: Partial<LongTaskStage> = {}): LongTaskStage {
  return stageOf({
    id: 'gray',
    title: '灰度',
    state: 'waiting',
    intervention: { title: '确认', fields: [{ key: 'who', label: '谁', required: true }] },
    resumable: true,
    answerable: true,
    ...over,
  });
}

describe('withRunsRoute：阶段树的读口与动作', () => {
  it('★★ 读路由按 path 回快照；空 path 回空', () => {
    const snapshot = snapshotOf();
    const facade = facadeOf([snapshot], { current: (workspace) => (workspace === '/w/a' ? [snapshot] : []) });
    const mounted = withRunsRoute(mountResult(), 'unit', facade);
    const read = mounted.routes[runsRouteOf('unit')];
    expect(read?.(new URLSearchParams('path=/w/a'))).toEqual({ ok: true, runs: [snapshot] });
    expect(read?.(new URLSearchParams())).toEqual({ ok: true, runs: [] });
  });

  it('★★ 停止：stoppableOf 才发；stopping 不发', () => {
    const stopped: string[] = [];
    const facade = facadeOf([snapshotOf()], {
      stop: (id) => {
        stopped.push(id);
        return true;
      },
      stoppableOf: () => true,
    });
    const mounted = withRunsRoute(mountResult(), 'unit', facade);
    const handle = actionOf(mounted, stopRouteOf('unit'));
    expect(handle({ id: 'run-1' })).toEqual({ ok: true, stopped: true });
    expect(stopped).toEqual(['run-1']);
    const closed = facadeOf([snapshotOf({ status: 'stopping' })], { stoppableOf: () => true });
    expect(actionOf(withRunsRoute(mountResult(), 'unit', closed), stopRouteOf('unit'))({ id: 'run-1' })).toEqual({
      ok: false,
      text: '已经在停，等模块收尾。',
    });
  });

  it('★★ seen 只有收尾后才成', () => {
    const facade = facadeOf([snapshotOf()], {
      seen: (id) => id === 'run-1',
    });
    const mounted = withRunsRoute(mountResult(), 'unit', facade);
    expect(actionOf(mounted, seenRouteOf('unit'))({ id: 'run-1' })).toEqual({ ok: true, seen: true });
    const running = facadeOf([snapshotOf()]);
    expect(actionOf(withRunsRoute(mountResult(), 'unit', running), seenRouteOf('unit'))({ id: 'run-1' })).toEqual({
      ok: false,
      text: '这一趟还在运行，结束后才能标记为已查看。',
    });
  });

  it('★★ recheck 带 stageId；不在等待 / 没有入口都拒绝', () => {
    const checked: string[] = [];
    const facade = facadeOf([snapshotOf({ status: 'needs-human', stages: [waitingOf()] })], {
      recheck: (_id, stageId) => {
        checked.push(stageId);
        return true;
      },
    });
    const mounted = withRunsRoute(mountResult(), 'unit', facade);
    expect(actionOf(mounted, recheckRouteOf('unit'))({ id: 'run-1', stageId: 'gray' })).toEqual({
      ok: true,
      rechecked: true,
    });
    expect(checked).toEqual(['gray']);
    expect(actionOf(mounted, recheckRouteOf('unit'))({ id: 'run-1', stageId: 'nope' })).toEqual({
      ok: false,
      text: '没有这一步，树可能已经变化。',
    });
    const closed = facadeOf([snapshotOf({ status: 'needs-human', stages: [waitingOf({ resumable: false })] })]);
    expect(actionOf(withRunsRoute(mountResult(), 'unit', closed), recheckRouteOf('unit'))({ id: 'run-1', stageId: 'gray' })).toEqual({
      ok: false,
      text: '这一步没有重查入口，模块没有提供重查处理。',
    });
  });

  it('★★ answer 带 stageId 与 values；必填项不齐拒绝', () => {
    const answered: Array<Readonly<Record<string, string>>> = [];
    const facade = facadeOf([snapshotOf({ status: 'needs-human', stages: [waitingOf()] })], {
      answer: (_id, _stageId, values) => {
        answered.push(values);
        return true;
      },
    });
    const mounted = withRunsRoute(mountResult(), 'unit', facade);
    const handle = actionOf(mounted, answerRouteOf('unit'));
    expect(handle({ id: 'run-1', stageId: 'gray', values: { who: 'a' } })).toEqual({ ok: true, answered: true });
    expect(answered).toEqual([{ who: 'a' }]);
    expect(handle({ id: 'run-1', stageId: 'gray', values: {} })).toEqual({
      ok: false,
      text: '回执未提交，还差必填项：谁。',
    });
  });
});
