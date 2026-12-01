import { describe, expect, it } from 'vitest';
import type { LongTaskTreeChange } from '@dsh-workbench/shared/host';
import { longTaskStopNotice, longTaskWaitNotice, notifyLongTaskTreeChange } from '../long-task-notice';
import { snapshotOf, stageOf } from './long-task-fixtures';

function changeOf(over: Partial<LongTaskTreeChange>): LongTaskTreeChange {
  return { kind: 'stage', snapshot: snapshotOf(), ...over };
}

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
    const agents = {
      get: () => ({
        status: 'busy',
        inject: (message: { readonly content: readonly { readonly type: string; readonly text?: string }[] }) => {
          const block = message.content[0];
          seen.push(block?.type === 'text' ? (block.text ?? '') : '');
        },
        followup: () => undefined,
      }),
    } as unknown as Parameters<typeof notifyLongTaskTreeChange>[0];
    notifyLongTaskTreeChange(agents, 'demo', change);
    notifyLongTaskTreeChange(agents, 'demo', change);
    expect(seen).toHaveLength(1);
  });
});
