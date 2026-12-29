import { describe, expect, it } from 'vitest';
import type { SessionNode } from '../session-node';
import { attentionOfNode } from '../session-attention';

function nodeOf(over: Partial<SessionNode> = {}): SessionNode {
  return {
    id: 's1',
    title: 's1',
    blank: false,
    running: false,
    runningSubagentCount: 0,
    longTask: false,
    longTaskWaiting: false,
    completed: false,
    pinned: false,
    updatedAt: 0,
    cwd: undefined,
    pendingInteraction: undefined,
    ...over,
  };
}

describe('session-attention：SessionNode 标志组合矩阵', () => {
  it('没有标志就是没有注意力', () => {
    expect(attentionOfNode(nodeOf())).toBeUndefined();
  });

  it('单个标志各自的 severity 与 pending', () => {
    expect(attentionOfNode(nodeOf({ pendingInteraction: 'approval' }))).toEqual({
      severity: 'warning',
      pending: 'approval',
    });
    expect(attentionOfNode(nodeOf({ pendingInteraction: 'plan-review' }))).toEqual({
      severity: 'warning',
      pending: 'plan-review',
    });
    expect(attentionOfNode(nodeOf({ pendingInteraction: 'question' }))).toEqual({
      severity: 'warning',
      pending: 'question',
    });
    expect(attentionOfNode(nodeOf({ longTaskWaiting: true }))).toEqual({ severity: 'warning' });
    expect(attentionOfNode(nodeOf({ running: true }))).toEqual({ severity: 'ongoing' });
    expect(attentionOfNode(nodeOf({ runningSubagentCount: 1 }))).toEqual({ severity: 'ongoing' });
    expect(attentionOfNode(nodeOf({ longTask: true }))).toEqual({ severity: 'ongoing' });
    expect(attentionOfNode(nodeOf({ completed: true }))).toEqual({ severity: 'done' });
  });

  it('优先级：待交互 > 长任务等人 > 在跑 / 长任务 / 子代理 > 完成', () => {
    expect(
      attentionOfNode(
        nodeOf({
          pendingInteraction: 'approval',
          longTaskWaiting: true,
          running: true,
          longTask: true,
          completed: true,
        }),
      ),
    ).toEqual({ severity: 'warning', pending: 'approval' });
    expect(
      attentionOfNode(nodeOf({ longTaskWaiting: true, running: true, longTask: true, completed: true })),
    ).toEqual({ severity: 'warning' });
    expect(attentionOfNode(nodeOf({ running: true, longTask: true, completed: true }))).toEqual({
      severity: 'ongoing',
    });
    expect(attentionOfNode(nodeOf({ longTask: true, completed: true }))).toEqual({ severity: 'ongoing' });
    expect(attentionOfNode(nodeOf({ runningSubagentCount: 2, completed: true }))).toEqual({
      severity: 'ongoing',
    });
  });
});
