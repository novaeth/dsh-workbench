import { randomUUID } from 'node:crypto';
import { hostHeldNotices, type HeldNotices, type NoticeMessage, type NoticeSource } from '../diy/held-notices';

export type { NoticeMessage } from '../diy/held-notices';

export const DEBUG_NOTICE_KIND = 'workbench-diy';

export function noticeMessage(text: string, summary: string, kind: string = DEBUG_NOTICE_KIND): NoticeMessage {
  return {
    role: 'user',
    id: randomUUID(),
    content: [{ type: 'text', text }],
    source: { kind, form: 'notice', summary },
  };
}

export function isNoticeMessage(value: unknown): value is NoticeMessage {
  if (typeof value !== 'object' || value === null) return false;
  const one = value as Partial<NoticeMessage>;
  const source = one.source as Partial<NoticeSource> | undefined;
  return (
    one.role === 'user' &&
    typeof one.id === 'string' &&
    Array.isArray(one.content) &&
    typeof source === 'object' &&
    source !== null &&
    typeof source.kind === 'string'
  );
}

export function requireNoticeMessage(value: unknown): NoticeMessage {
  if (!isNoticeMessage(value)) {
    throw new Error(
      'notice 得是 dsh 的 UserMessage 形状（role / id / content / source.kind）—— 裸字符串会写坏会话日志（agent/inbox/spliced requires message objects）',
    );
  }
  return value;
}

export interface NoticeAgent {
  readonly status: string;
  inject(message: NoticeMessage): void;
  followup(message: NoticeMessage): void;
}

export interface AgentsLookup {
  get(id: string): NoticeAgent | undefined;
}

export type NoticeMode = 'wake' | 'hold' | 'drop';

export type NoticeDelivery = 'followup' | 'inject' | 'held' | 'none' | 'skipped-idle';

export function holdNotice(sessionId: string, message: NoticeMessage, held: HeldNotices = hostHeldNotices()): void {
  const checked = requireNoticeMessage(message);
  held.hold(sessionId, checked);
}

export function takeHeldNotices(sessionId: string, held: HeldNotices = hostHeldNotices()): NoticeMessage[] {
  return held.take(sessionId);
}

export function deliverDebugNotice(
  agents: AgentsLookup | undefined,
  sessionId: string,
  message: NoticeMessage,
  mode: NoticeMode = 'wake',
  held: HeldNotices = hostHeldNotices(),
): NoticeDelivery {
  const notice = requireNoticeMessage(message);
  const agent = agents?.get(sessionId);
  if (agent === undefined) {
    if (mode === 'drop') return 'none';
    holdNotice(sessionId, notice, held);
    return 'held';
  }
  if (agent.status !== 'idle') {
    agent.inject(notice);
    return 'inject';
  }
  if (mode === 'wake') {
    agent.followup(notice);
    return 'followup';
  }
  if (mode === 'hold') {
    holdNotice(sessionId, notice, held);
    return 'held';
  }
  return 'skipped-idle';
}
