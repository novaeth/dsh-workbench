export interface LongTaskNavigation {
  openDetail(unit: string, id: string): void;
  openWorkspace(path: string, session?: string): void;
}

let navigation: LongTaskNavigation | null = null;

export function setLongTaskNavigation(next: LongTaskNavigation | null): void {
  navigation = next;
}

export function openLongTaskDetailOf(unit: string, id: string): void {
  navigation?.openDetail(unit, id);
}

export function openLongTaskWorkspace(path: string, session?: string): void {
  navigation?.openWorkspace(path, session);
}

export function openBootLongTaskDetail(): void {
  if (typeof globalThis.location === 'undefined') return;
  const param = new URLSearchParams(globalThis.location.search).get('wbLongTask');
  if (param === null) return;
  const cut = param.indexOf(':');
  if (cut <= 0) return;
  const url = new URL(globalThis.location.href);
  url.searchParams.delete('wbLongTask');
  globalThis.history.replaceState(null, '', url);
  globalThis.setTimeout(() => {
    navigation?.openDetail(param.slice(0, cut), param.slice(cut + 1));
  }, 0);
}
