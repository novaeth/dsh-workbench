import { parseJsonLoose } from '@dsh-workbench/shared';

export const FIXED_PANEL_ID = 'plugins';

const PINLESS_PANELS = new Set([FIXED_PANEL_ID]);

export function isPanelShown(
  id: string,
  unpinned: readonly string[],
  hasActions = true,
): boolean {
  return PINLESS_PANELS.has(id) || !hasActions || !unpinned.includes(id);
}

export function canUnpinPanel(id: string, hasActions: boolean): boolean {
  return hasActions && !PINLESS_PANELS.has(id);
}

export function withPanelPinned(
  unpinned: readonly string[],
  id: string,
  pinned: boolean,
): readonly string[] {
  if (PINLESS_PANELS.has(id) || unpinned.includes(id) !== pinned) return unpinned;
  return pinned ? unpinned.filter((entry) => entry !== id) : [...unpinned, id];
}

export function unpinnedFromText(raw: string | null): readonly string[] {
  const parsed = parseJsonLoose(raw);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((id): id is string => typeof id === 'string' && id !== '');
}
