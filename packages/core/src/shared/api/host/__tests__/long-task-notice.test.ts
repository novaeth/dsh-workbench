import { describe, expect, it } from 'vitest';
import type { LongTaskStageWait, LongTaskTreeChange } from '@dsh-workbench/shared/host-internal/longtask';
import {
  createWaitNoticers,
  longTaskStopNotice,
  longTaskWaitNotice,
  notifyLongTaskTreeChange,
} from '../unit/long-task-notice';
import { snapshotOf, stageOf } from './long-task-fixtures';
import { createHeldNotices } from '../diy/held-notices';

function changeOf(over: Partial<LongTaskTreeChange>): LongTaskTreeChange {
  return { kind: 'stage', snapshot: snapshotOf(), ...over };
}

function waitOf(over: Partial<LongTaskStageWait> = {}): LongTaskStageWait {
  return {
    mode: 'auto',
    timedOut: false,
    checking: false,
    checks: 0,
    since: '2026-12-01T02:00:00.000Z',
    idleSince: '2026-12-01T02:00:00.000Z',
    timeoutMs: 10000,
    ...over,
  };
}

function agentsOf(seen: string[]): Parameters<typeof notifyLongTaskTreeChange>[0] {
  return {
    get: () => ({
      status: 'busy',
      inject: (message: { readonly content: readonly { readonly type: string; readonly text?: string }[] }) => {
        const block = message.content[0];
        seen.push(block?.type === 'text' ? (block.text ?? '') : '');
      },
      followup: () => undefined,
    }),
  } as unknown as Parameters<typeof notifyLongTaskTreeChange>[0];
}

const held = createHeldNotices();

describe('长任务通知：停止与等待都从阶段树取', () => {
  it('★★ 停止：stopping 才发，自己发起的不发', () => {
    const snapshot = snapshotOf({ status: 'stopping', session: 's1' });
    const notice = longTaskStopNotice('demo', changeOf({ kind: 'stop', snapshot, by: 's2' }));
    expect(notice?.session).toBe('s1');
    expect(notice?.summary).toContain('已请求停止');
    expect(longTaskStopNotice('demo', changeOf({ kind: 'stop', snapshot, by: 's1' }))).toBeNull();
    expect(longTaskStopNotice('demo', changeOf({ kind: 'stop', snapshot: snapshotOf() }))).toBeNull();
  });

  it('★★ 等待通知带上处理入口：干预里有 open-url 就把地址写进消息', () => {
    const waiting = stageOf({
      id: 'push',
      title: '推送镜像',
      state: 'waiting',
      intervention: {
        title: '登录发布台',
        actions: [{ kind: 'open-url', url: 'https://example.com/login', label: '打开登录页' }],
      },
      progress: { done: 0, total: 1 },
    });
    const snapshot = snapshotOf({ status: 'needs-human', session: 's1', stages: [waiting] });
    const notice = longTaskWaitNotice('demo', changeOf({ kind: 'stage', snapshot, stageId: 'push' }));
    const block = notice?.message.content[0];
    const text = block?.type === 'text' ? block.text : '';
    expect(text).toContain('https://example.com/login');
    expect(text).toContain('打开登录页');
  });

  it('★★ 等待：停在具体阶段，带 intervention.title；同一个阶段只提示一次', () => {
    const waiting = stageOf({
      id: 'gray',
      title: '灰度',
      state: 'waiting',
      intervention: { title: '确认发布' },
      progress: { done: 0, total: 1 },
    });
    const snapshot = snapshotOf({ status: 'needs-human', session: 's1', stages: [waiting] });
    const change = changeOf({ kind: 'stage', snapshot, stageId: 'gray' });
    const notice = longTaskWaitNotice('demo', change);
    expect(notice?.session).toBe('s1');
    expect(notice?.summary).toContain('在等你处理');
    const block = notice?.message.content[0];
    expect(block?.type === 'text' ? block.text : '').toContain('确认发布');
    expect(longTaskWaitNotice('demo', changeOf({ kind: 'settle', snapshot }))).toBeNull();
    const seen: string[] = [];
    const agents = agentsOf(seen);
    const noticers = createWaitNoticers(held);
    notifyLongTaskTreeChange(agents, 'demo', change, { noticers, held });
    notifyLongTaskTreeChange(agents, 'demo', change, { noticers, held });
    expect(seen).toHaveLength(1);
  });

  it('★★ 等待节点照发，但明说处理完不用回来点；没有 wait 的旧节点文案不变', () => {
    const waiting = stageOf({
      id: 'gray',
      title: '灰度',
      state: 'waiting',
      intervention: { title: '确认发布', hint: '发布台点一下' },
      wait: waitOf(),
      progress: { done: 0, total: 1 },
    });
    const snapshot = snapshotOf({ status: 'needs-human', session: 's1', stages: [waiting] });
    const change = changeOf({ kind: 'stage', snapshot, stageId: 'gray' });
    const auto = longTaskWaitNotice('demo', change);
    const autoBlock = auto?.message.content[0];
    expect(autoBlock?.type === 'text' ? autoBlock.text : '').toContain('处理完不用回工作台操作');
    expect(autoBlock?.type === 'text' ? autoBlock.text : '').not.toContain('按「我已处理」');
    const seenWait: string[] = [];
    notifyLongTaskTreeChange(agentsOf(seenWait), 'demo-wait', change, { noticers: createWaitNoticers(held), held });
    expect(seenWait).toHaveLength(1);

    const legacy = stageOf({
      id: 'legacy',
      title: '灰度',
      state: 'waiting',
      intervention: { title: '确认发布', hint: '发布台点一下' },
      progress: { done: 0, total: 1 },
    });
    const legacySnapshot = snapshotOf({ status: 'needs-human', session: 's1', stages: [legacy] });
    const legacyChange = changeOf({ kind: 'stage', snapshot: legacySnapshot, stageId: 'legacy' });
    expect(longTaskWaitNotice('demo', legacyChange)).not.toBeNull();
    const seenLegacy: string[] = [];
    notifyLongTaskTreeChange(agentsOf(seenLegacy), 'demo-legacy', legacyChange, { noticers: createWaitNoticers(held), held });
    expect(seenLegacy).toHaveLength(1);
  });

  it('★★ 新一代允许同一等待再提醒一次：跨代沉默不算去重', () => {
    const waiting = stageOf({
      id: 'gray',
      title: '灰度',
      state: 'waiting',
      intervention: { title: '确认发布' },
      progress: { done: 0, total: 1 },
    });
    const snapshot = snapshotOf({ status: 'needs-human', session: 's1', stages: [waiting] });
    const change = changeOf({ kind: 'stage', snapshot, stageId: 'gray' });
    const seen: string[] = [];
    const first = createWaitNoticers(held);
    notifyLongTaskTreeChange(agentsOf(seen), 'demo', change, { noticers: first, held });
    notifyLongTaskTreeChange(agentsOf(seen), 'demo', change, { noticers: first, held });
    expect(seen).toHaveLength(1);

    notifyLongTaskTreeChange(agentsOf(seen), 'demo', change, { noticers: createWaitNoticers(held), held });
    expect(seen).toHaveLength(2);
  });
});
