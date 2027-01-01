import type { DshClientContext, DshReferenceInsert, DshSessionInput, SessionId } from '@dsh-workbench/shared';
import { systemTimers, buildMarker, decodeLenient, encodeRef, markerBody, type ContextRef } from '@dsh-workbench/shared';
import { createListeners } from '@/kernel/client/store-kit';
import { createRuntimeSlot } from '@/kernel/client/runtime-slot';

export const CONTEXT_SOURCE = 'workbench';

export type ChipResult = 'inserted' | 'unavailable';

export interface ContextChipsDeps {
  currentSessionId(): string | undefined;
}

export interface ContextChipsRuntime {
  install(ctx: DshClientContext, deps: ContextChipsDeps): void;
  add(ref: ContextRef, label: string): ChipResult;
  dispose(): void;
}

const INSERT_RETRY_MAX = 5;
const INSERT_RETRY_DELAY_MS = 80;

export function createContextChipsRuntime(): ContextChipsRuntime {
  let runtime: { ctx: DshClientContext; deps: ContextChipsDeps } | null = null;
  const inserted = new Set<string>();
  const lexiconListeners = createListeners();

  function install(ctx: DshClientContext, deps: ContextChipsDeps): void {
    runtime = { ctx, deps };
    ctx.effect(() => () => {
      if (runtime?.ctx === ctx) runtime = null;
      inserted.clear();
      lexiconListeners.clear();
    }, 'dsh-workbench: 对话引用源卸载后复位');

    const triggers = ctx.inputTriggers;
    if (triggers === undefined) return;

    ctx.effect(
      () =>
        triggers.registerSource({
          trigger: '@',
          name: CONTEXT_SOURCE,
          candidates: async () => [],
          onPick: () => undefined,
          lexicon: () => [...inserted],
          subscribeLexicon: (_session: unknown, listener: () => void) =>
            lexiconListeners.subscribe(listener),
          codec: {
            clipboardText: (ref: string) => serializeChipRef(ref),
            serialize: async (ref: string) => serializeChipRef(ref),
          },
        }),
      'dsh-workbench: 对话引用源',
    );
  }

  function add(ref: ContextRef, label: string): ChipResult {
    const here = runtime;
    if (here === null) return 'unavailable';

    const sessionId = here.deps.currentSessionId();
    if (sessionId === undefined) return 'unavailable';

    const sessions = here.ctx.get('sessions');
    const conversation = here.ctx.get('conversation');
    if (sessions === undefined || conversation === undefined) return 'unavailable';

    const actx = sessions.scope(sessionId as SessionId);
    if (actx === undefined) return 'unavailable';

    let input;
    try {
      input = conversation.input.for(actx) as DshSessionInput;
    } catch {
      return 'unavailable';
    }
    if (input === undefined) return 'unavailable';

    const reference: DshReferenceInsert = {
      source: CONTEXT_SOURCE,
      ref: encodeRef(ref),
      label,
      appearance: 'file',
      clipboardText: `@${label}`,
    };

    let settled: ChipResult = 'unavailable';
    const attempt = (left: number): void => {
      try {
        const snapshot = input.state.getSnapshot();
        const caret = input.caretSpan?.();
        if (snapshot !== undefined && caret !== undefined) {
          const ok = input.insertReference(reference, {
            start: caret.start,
            end: caret.end,
            draftRev: snapshot.draftRev,
          });
          if (ok) {
            settled = 'inserted';
            inserted.add(markerBody(encodeRef(ref)));
            lexiconListeners.notify();
            return;
          }
        }
      } catch {
      }
      if (left > 0) {
        systemTimers.setTimeout(() => attempt(left - 1), INSERT_RETRY_DELAY_MS);
      }
    };
    attempt(INSERT_RETRY_MAX);

    return settled;
  }

  return {
    install,
    add,
    dispose: () => {
      runtime = null;
      inserted.clear();
      lexiconListeners.clear();
    },
  };
}

const slot = createRuntimeSlot(createContextChipsRuntime());

export const installContextChipsRuntime = (runtime: ContextChipsRuntime): void => {
  slot.install(runtime);
};

export function currentContextChips(): ContextChipsRuntime {
  return slot.current();
}

export function serializeChipRef(encoded: string): string {
  const ref = decodeLenient(encoded);
  return ref === undefined ? `@${encoded}` : buildMarker(ref);
}
