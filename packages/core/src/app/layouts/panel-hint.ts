import { useSyncExternalStore } from 'react';
import type { Translate } from '@dsh-workbench/shared';

export type PanelHintTone = 'warning' | 'danger';

export interface PanelHint {
  readonly labelKey: string;
  readonly tone: PanelHintTone;
  readonly moreKeys?: readonly string[];
  readonly params?: Readonly<Record<string, string | number>>;
}

const hints = new Map<string, PanelHint>();
const listeners = new Set<() => void>();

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

export function publishPanelHint(id: string, hint: PanelHint | null): void {
  if (sameHint(hints.get(id) ?? null, hint)) return;

  if (hint === null) hints.delete(id);
  else hints.set(id, hint);
  for (const listener of [...listeners]) listener();
}

export function panelHintOf(id: string | null): PanelHint | null {
  return id === null ? null : (hints.get(id) ?? null);
}

export function subscribePanelHints(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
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
