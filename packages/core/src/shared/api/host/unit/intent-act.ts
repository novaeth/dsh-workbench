import type { PostResource } from '@dsh-workbench/shared/host-internal/runtime';
import { now as clockNow } from '@dsh-workbench/shared/host-internal/runtime';
import {
  deliverDebugNotice,
  type AgentsLookup,
  type NoticeDelivery,
  type NoticeMessage,
  type NoticeMode,
} from './notice';
import type { HeldNotices } from '../diy/held-notices';
import { isRecord } from '@dsh-workbench/shared/host-internal/guards';

export interface IntentActDeps<TStore, S, I extends string> {
  readonly store: () => TStore | undefined;
  readonly agents: () => AgentsLookup | undefined;
  readonly held: HeldNotices;
  readonly now?: (() => number) | undefined;
  readonly notice?: ((intent: I, state: S) => { message: NoticeMessage; summary: string }) | undefined;
}

export interface IntentActMove<S, Extra extends object> {
  readonly ok: boolean;
  readonly code?: string | undefined;
  readonly state: S;
  readonly extra?: Extra | undefined;
}

export interface IntentActSpec<I extends string, S extends { readonly sessionId: string }, TStore> {
  readonly parse: (raw: unknown) => I | null;
  readonly invalidText: string;
  readonly unavailableText: string;
  readonly refusalText: (code: string) => string;
  readonly mode: (intent: I) => NoticeMode;
  readonly notice: (intent: I, state: S) => { message: NoticeMessage; summary: string };
  readonly transition: (
    store: TStore,
    intent: I,
    live: S,
    at: number,
  ) => IntentActMove<S, object> | Promise<IntentActMove<S, object>>;
  readonly settle?: ((store: TStore, intent: I) => Promise<void> | void) | undefined;
}

export function intentActOf<I extends string, S extends { readonly sessionId: string }, TStore extends { live(at: number): S | null }>(
  deps: IntentActDeps<TStore, S, I>,
  spec: IntentActSpec<I, S, TStore>,
): PostResource {
  const now = (): number => deps.now?.() ?? clockNow();
  const thenable = (value: unknown): value is PromiseLike<unknown> =>
    isRecord(value) && typeof (value as unknown as PromiseLike<unknown>).then === 'function';
  return {
    resource: 'act',
    handle(payload) {
      const intent = spec.parse((payload as { intent?: unknown } | null)?.intent);
      if (intent === null) return { ok: false, text: spec.invalidText };
      const store = deps.store();
      const at = now();
      const live = store?.live(at) ?? null;
      if (store === undefined || live === null) return { ok: false, text: spec.unavailableText };
      const finish = (moved: IntentActMove<S, object>): unknown => {
        if (!moved.ok) return { ok: false, text: spec.refusalText(moved.code ?? '') };
        const notice = deps.notice?.(intent, moved.state) ?? spec.notice(intent, moved.state);
        const delivered: NoticeDelivery = deliverDebugNotice(
          deps.agents(),
          live.sessionId,
          notice.message,
          spec.mode(intent),
          deps.held,
        );
        const receipt = {
          ok: true,
          intent,
          delivered,
          summary: notice.summary,
          ...(moved.extra ?? {}),
          state: store.live(now()),
        };
        const settled = spec.settle?.(store, intent);
        return thenable(settled) ? Promise.resolve(settled).then(() => receipt) : receipt;
      };
      const moved = spec.transition(store, intent, live, at);
      return thenable(moved)
        ? Promise.resolve(moved).then((resolved) => finish(resolved as IntentActMove<S, object>))
        : finish(moved as IntentActMove<S, object>);
    },
  };
}
