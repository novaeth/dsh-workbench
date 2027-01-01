import type { DebugIntent, DebugMove, DebugState, DebugStore } from '@dsh-workbench/shared/host-internal/diy';
import type { PostResource } from '@dsh-workbench/shared/host-internal/runtime';
import { parseDebugIntent } from '@dsh-workbench/shared/host-internal/diy';
import type { HeldNotices } from './held-notices';
import { intentActOf } from '../unit/intent-act';
import { noticeMessage, type AgentsLookup, type NoticeMessage, type NoticeMode } from '../unit/notice';

export type { NoticeMessage } from '../unit/notice';

const INTENT_WORD: Readonly<Record<DebugIntent, string>> = {
  pause: '暂停',
  resume: '继续',
  stop: '结束',
};

export function debugNoticeText(intent: DebugIntent, state: DebugState): string {
  const head = `［调试 · ${state.title === '' ? '工作区' : state.title}］用户按了「${INTENT_WORD[intent]}」：`;
  if (intent === 'pause') {
    return (
      `${head}${state.unit} 本次调试已暂停。现在不要再看该页面：看屏、操作页面、网络与日志工具均不可用。` +
      '需要继续时等待用户选择「继续」；在此之前照常修改源码 / 构建 / 运行门禁。'
    );
  }
  if (intent === 'resume') {
    return (
      `${head}${state.unit} 本次调试已恢复，页面操作重新归属本次调试。` +
      '页面或看板不符时仍会被拒绝；被拒时说明具体是哪一种不符。'
    );
  }
  return `${head}${state.unit} 本次调试已结束（占用已解除）。需要再次调试时重新 start。`;
}

export function debugNoticeSummary(intent: DebugIntent, state: DebugState): string {
  return `调试：用户按了${INTENT_WORD[intent]}（${state.unit}）`;
}

export function debugNotice(intent: DebugIntent, state: DebugState): { message: NoticeMessage; summary: string } {
  const summary = debugNoticeSummary(intent, state);
  return { summary, message: noticeMessage(debugNoticeText(intent, state), summary) };
}

const NOTICE_MODE: Readonly<Record<DebugIntent, NoticeMode>> = {
  resume: 'wake',
  pause: 'hold',
  stop: 'drop',
};

const REFUSAL: Readonly<Record<string, string>> = {
  'already-paused': '这一场已经是暂停态了',
  'already-debugging': '这一场本来就在调试中',
  none: '现在没有调试态',
  'not-owner': '这场调试不是这个会话的',
};

export interface DebugActDeps {
  readonly store: () => DebugStore | undefined;
  readonly agents: () => AgentsLookup | undefined;
  readonly held?: HeldNotices | undefined;
  readonly now?: (() => number) | undefined;
  readonly notice?: ((intent: DebugIntent, state: DebugState) => { message: NoticeMessage; summary: string }) | undefined;
}

export function debugActResource(deps: DebugActDeps): PostResource {
  return intentActOf<DebugIntent, DebugState, DebugStore>(deps, {
    parse: parseDebugIntent,
    invalidText: '不认识的意图（只认 pause / resume / stop）',
    unavailableText: '现在没有调试态 —— 没什么可暂停 / 继续 / 结束的',
    refusalText: (code) => REFUSAL[code] ?? `按不动：${code}`,
    mode: (intent) => NOTICE_MODE[intent],
    notice: (intent, state) => deps.notice?.(intent, state) ?? debugNotice(intent, state),
    transition: (store, intent, live, at) => {
      const move: DebugMove =
        intent === 'pause'
          ? store.pause(live.sessionId, at)
          : intent === 'resume'
            ? store.resume(live.sessionId, at)
            : store.stop(live.sessionId, at);
      return move.ok ? { ok: true, state: move.state } : { ok: false, code: move.code, state: live };
    },
    settle: (store, intent) => (intent === 'stop' ? store.settle?.() : undefined),
  });
}
