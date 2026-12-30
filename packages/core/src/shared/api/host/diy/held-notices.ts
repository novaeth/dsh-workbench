import type { DiagRecorder } from '@dsh-workbench/shared/host-internal/runtime';

export interface NoticeTextBlock {
  readonly type: 'text';
  readonly text: string;
}

export interface NoticeSource {
  readonly kind: string;
  readonly form: 'notice';
  readonly summary: string;
}

export interface NoticeMessage {
  readonly role: 'user';
  readonly id: string;
  readonly content: readonly NoticeTextBlock[];
  readonly source: NoticeSource;
}

export const HELD_NOTICE_LIMIT = 32;

export interface HeldNotices {
  hold(sessionId: string, message: NoticeMessage): void;
  take(sessionId: string): NoticeMessage[];
  flushInto(target: HeldNotices): number;
  size(): number;
  clear(): void;
}

export interface HeldNoticeOptions {
  readonly limit?: number | undefined;
  readonly diag?: (() => DiagRecorder | undefined) | undefined;
}

export function createHeldNotices(options: HeldNoticeOptions = {}): HeldNotices {
  const limit = options.limit ?? HELD_NOTICE_LIMIT;
  const known = new Map<string, NoticeMessage[]>();
  return {
    hold(sessionId: string, message: NoticeMessage): void {
      const list = known.get(sessionId);
      if (list === undefined) {
        known.set(sessionId, [message]);
        return;
      }
      list.push(message);
      while (list.length > limit) {
        list.shift();
        options.diag?.()?.record({
          code: 'HELD_NOTICE_DROPPED',
          cause: { message: '待投递通知积压，最早的一条被丢弃。' },
        });
      }
    },
    take(sessionId: string): NoticeMessage[] {
      const list = known.get(sessionId) ?? [];
      known.delete(sessionId);
      return list;
    },
    flushInto(target: HeldNotices): number {
      let moved = 0;
      for (const [sessionId, list] of known) {
        for (const message of list) {
          target.hold(sessionId, message);
          moved += 1;
        }
      }
      known.clear();
      return moved;
    },
    size(): number {
      let total = 0;
      for (const list of known.values()) total += list.length;
      return total;
    },
    clear(): void {
      known.clear();
    },
  };
}

let hostDiag: DiagRecorder | undefined;

const HOST = createHeldNotices({ diag: () => hostDiag });

export function hostHeldNotices(): HeldNotices {
  return HOST;
}

export function setHeldNoticesDiag(diag: DiagRecorder | undefined): void {
  hostDiag = diag;
}

export function resetHeldNotices(): void {
  HOST.clear();
  hostDiag = undefined;
}
