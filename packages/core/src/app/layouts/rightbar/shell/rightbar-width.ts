import type { DshLayoutPanels } from '@dsh-workbench/shared';
import { parseJsonLoose, STORAGE_KEY_RIGHTBAR_WIDTH } from '@dsh-workbench/shared';
import { rawKey } from '@/shared/hooks/runtime/browser-prefs';

const NATIVE_LAYOUT_WIDTHS_KEY = 'dsh.layout.widths';

const nativeWidths = rawKey(NATIVE_LAYOUT_WIDTHS_KEY);
const legacyWidth = rawKey(STORAGE_KEY_RIGHTBAR_WIDTH);

export const RIGHTBAR_DEFAULT_WIDTH = 420;

export const RIGHTBAR_WIDTH_MAX = 4000;

export function parseRightbarWidth(raw: string | null): number | null {
  if (raw === null) return null;
  const px = Number(raw);
  if (!Number.isFinite(px) || px <= 0) return null;
  return Math.round(Math.min(px, RIGHTBAR_WIDTH_MAX));
}

export function nativeRightbarWidth(): number | null {
  const raw = nativeWidths.read();
  if (raw === null) return null;
  const saved = parseJsonLoose(raw);
  if (typeof saved !== 'object' || saved === null) return null;
  const value = Reflect.get(saved, 'rightbar');
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function legacyRightbarWidth(): number | null {
  return parseRightbarWidth(legacyWidth.read());
}

export function adoptRightbarWidth(): void {
  if (nativeRightbarWidth() !== null) legacyWidth.write(null);
}

export function seedRightbarWidth(panels: DshLayoutPanels | undefined): void {
  if (nativeRightbarWidth() !== null) {
    legacyWidth.write(null);
    return;
  }
  const set = panels?.setRightbar;
  if (typeof set !== 'function') return;
  set.call(panels, legacyRightbarWidth() ?? RIGHTBAR_DEFAULT_WIDTH);
  if (nativeRightbarWidth() !== null) legacyWidth.write(null);
}
