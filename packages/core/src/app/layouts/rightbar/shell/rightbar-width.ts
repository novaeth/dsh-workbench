import type { DshLayoutPanels } from '@dsh-workbench/shared';
import { parseJsonLoose, STORAGE_KEY_RIGHTBAR_WIDTH, readText, writeText } from '@dsh-workbench/shared';

const NATIVE_LAYOUT_WIDTHS_KEY = 'dsh.layout.widths';

export const RIGHTBAR_DEFAULT_WIDTH = 420;

export const RIGHTBAR_WIDTH_MAX = 4000;

export function parseRightbarWidth(raw: string | null): number | null {
  if (raw === null) return null;
  const px = Number(raw);
  if (!Number.isFinite(px) || px <= 0) return null;
  return Math.round(Math.min(px, RIGHTBAR_WIDTH_MAX));
}

export function nativeRightbarWidth(): number | null {
  const raw = readText(NATIVE_LAYOUT_WIDTHS_KEY);
  if (raw === null) return null;
  const saved = parseJsonLoose(raw);
  if (typeof saved !== 'object' || saved === null) return null;
  const value = Reflect.get(saved, 'rightbar');
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function legacyRightbarWidth(): number | null {
  return parseRightbarWidth(readText(STORAGE_KEY_RIGHTBAR_WIDTH));
}

export function adoptRightbarWidth(): void {
  if (nativeRightbarWidth() !== null) writeText(STORAGE_KEY_RIGHTBAR_WIDTH, null);
}

export function seedRightbarWidth(panels: DshLayoutPanels | undefined): void {
  if (nativeRightbarWidth() !== null) {
    writeText(STORAGE_KEY_RIGHTBAR_WIDTH, null);
    return;
  }
  const set = panels?.setRightbar;
  if (typeof set !== 'function') return;
  set.call(panels, legacyRightbarWidth() ?? RIGHTBAR_DEFAULT_WIDTH);
  if (nativeRightbarWidth() !== null) writeText(STORAGE_KEY_RIGHTBAR_WIDTH, null);
}
