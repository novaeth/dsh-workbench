import { useSyncExternalStore } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { createListeners } from '@/kernel/client/store-kit';
import { bindRuntimeSlot } from '@/kernel/client/runtime-slot';

export type PanelHintTone = 'warning' | 'danger';

export interface PanelHint {
  readonly labelKey: string;
  readonly tone: PanelHintTone;
  readonly moreKeys?: readonly string[];
  readonly params?: Readonly<Record<string, string | number>>;
}

export interface PanelHintsRuntime {
  publish(id: string, hint: PanelHint | null): void;
  hintOf(id: string | null): PanelHint | null;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

function sameParams(
  left: Readonly<Record<string, string | number>> | undefined,
  right: Readonly<Record<string, string | number>> | undefined,
): boolean {
  const leftKeys = Object.keys(left ?? {});
  const rightKeys = Object.keys(right ?? {});
  return (
    leftKeys.length === rightKeys.length &&
    leftKeys.every((key) => left?.[key] === right?.[key])
  );
}

function sameHint(left: PanelHint | null, right: PanelHint | null): boolean {
  if (left === null || right === null) return left === right;
  const rightHint = right;
  if (left.labelKey !== rightHint.labelKey || left.tone !== rightHint.tone) return false;
  if (!sameParams(left.params, rightHint.params)) return false;
  const leftMore = left.moreKeys ?? [];
  const rightMore = rightHint.moreKeys ?? [];
  return (
    leftMore.length === rightMore.length && leftMore.every((key, index) => key === rightMore[index])
  );
}

export function createPanelHintsRuntime(): PanelHintsRuntime {
  let hints = new Map<string, PanelHint>();
  const listeners = createListeners();
  return {
    publish: (id, hint) => {
      if (sameHint(hints.get(id) ?? null, hint)) return;
      if (hint === null) hints.delete(id);
      else hints.set(id, hint);
      listeners.notify();
    },
    hintOf: (id) => (id === null ? null : (hints.get(id) ?? null)),
    subscribe: (listener) => listeners.subscribe(listener),
    dispose: () => {
      listeners.clear();
      hints = new Map<string, PanelHint>();
    },
  };
}

const slot = bindRuntimeSlot(createPanelHintsRuntime());

export const installPanelHintsRuntime = (next: PanelHintsRuntime): void => {
  slot.install(next);
};

export function publishPanelHint(id: string, hint: PanelHint | null): void {
  slot.methods.publish(id, hint);
}

export function panelHintOf(id: string | null): PanelHint | null {
  return slot.methods.hintOf(id);
}

export function subscribePanelHints(listener: () => void): () => void {
  return slot.methods.subscribe(listener);
}

export function usePanelHint(id: string | null): PanelHint | null {
  return useSyncExternalStore(subscribePanelHints, () => panelHintOf(id));
}

export function panelRowName(label: string, hint: PanelHint | null, t: Translate): string {
  if (hint === null) return label;
  const parts = [hint.labelKey, ...(hint.moreKeys ?? [])].map((key) =>
    t(key, hint.params ?? {}),
  );
  return t('panels.labelWithHint', { label, hint: parts.join(t('panels.hintJoin')) });
}
