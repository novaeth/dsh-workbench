import type { DshClientContext } from '@dsh-workbench/shared';
import type { SidebarEditionSnapshot } from '@/kernel/contract/sidebar-edition';
import { readSidebarEdition } from '@/shared/hooks/sidebar-edition';
import { planSidebarEdition } from './edition-plan';
import { runtimeSidebarEdition, setRuntimeSidebarEdition } from './edition';

const RETRY_KEY = 'dsh-workbench.sidebar-edition-retry';
const WAIT_MS = 2500;
const BOOT_MS = 1200;
const CUSTOM_RELOADS = 2;
const OFFICIAL_RELOADS = 3;

function retryCount(): number {
  try {
    return Number(globalThis.sessionStorage?.getItem(RETRY_KEY) ?? '0') || 0;
  } catch {
    return 0;
  }
}

function setRetryCount(value: number): void {
  try {
    if (value <= 0) globalThis.sessionStorage?.removeItem(RETRY_KEY);
    else globalThis.sessionStorage?.setItem(RETRY_KEY, String(value));
  } catch {
    return;
  }
}

function reloadPage(): void {
  try {
    globalThis.location?.reload();
  } catch {
    return;
  }
}

let sideOwner: { readonly ctx: DshClientContext; readonly register: () => void } | null = null;
let waitStop: (() => void) | null = null;
let waitPoll: ReturnType<typeof setInterval> | null = null;
let waitTimer: ReturnType<typeof setTimeout> | null = null;

function officialPresent(ctx: DshClientContext): boolean {
  return (ctx.slots.entriesOfSlot?.('sidebar') ?? []).length > 0;
}

function clearWaits(): void {
  waitStop?.();
  waitStop = null;
  if (waitPoll !== null) {
    clearInterval(waitPoll);
    waitPoll = null;
  }
  if (waitTimer !== null) {
    clearTimeout(waitTimer);
    waitTimer = null;
  }
}

function registerOwn(): void {
  if (sideOwner === null) return;
  setRetryCount(0);
  setRuntimeSidebarEdition('custom');
  sideOwner.register();
}

function watchSidebar(ctx: DshClientContext, done: () => boolean): void {
  waitStop = ctx.slots.subscribe('sidebar', () => {
    if (done()) clearWaits();
  });
  waitPoll = setInterval(() => {
    if (done()) clearWaits();
  }, 100);
}

function armCustomWait(): void {
  const ctx = sideOwner?.ctx;
  if (ctx === undefined) return;
  clearWaits();
  if (!officialPresent(ctx)) {
    registerOwn();
    return;
  }
  watchSidebar(ctx, () => {
    if (officialPresent(ctx)) return false;
    registerOwn();
    return true;
  });
  waitTimer = setTimeout(() => {
    clearWaits();
    if (!officialPresent(ctx)) {
      registerOwn();
      return;
    }
    if (retryCount() < CUSTOM_RELOADS) {
      setRetryCount(retryCount() + 1);
      reloadPage();
    }
  }, WAIT_MS);
}

function armOfficialWait(): void {
  const ctx = sideOwner?.ctx;
  if (ctx === undefined) return;
  clearWaits();
  if (officialPresent(ctx)) {
    setRetryCount(0);
    return;
  }
  watchSidebar(ctx, () => {
    if (!officialPresent(ctx)) return false;
    setRetryCount(0);
    return true;
  });
  waitTimer = setTimeout(() => {
    clearWaits();
    if (officialPresent(ctx)) {
      setRetryCount(0);
      return;
    }
    if (retryCount() < OFFICIAL_RELOADS) {
      setRetryCount(retryCount() + 1);
      reloadPage();
    }
  }, WAIT_MS);
}

export function bootSidebarEdition(ctx: DshClientContext, register: () => void): void {
  sideOwner = { ctx, register };
  let alive = true;
  let snapshot: SidebarEditionSnapshot | undefined;
  let settled = false;

  const settle = (): void => {
    if (!alive) return;
    settled = true;
    if (snapshot === undefined) {
      if (officialPresent(ctx)) return;
      registerOwn();
      return;
    }
    if (runtimeSidebarEdition() !== snapshot.edition) setRuntimeSidebarEdition(snapshot.edition);
    const plan = planSidebarEdition({
      preferred: snapshot.preferred,
      officialPresent: officialPresent(ctx),
    });
    if (plan === 'keep-official') {
      clearWaits();
      setRetryCount(0);
      return;
    }
    if (plan === 'register-own') {
      clearWaits();
      registerOwn();
      return;
    }
    if (plan === 'wait-custom') {
      armCustomWait();
      return;
    }
    if (plan === 'wait-official') armOfficialWait();
  };

  const bootTimer = setTimeout(() => {
    if (!settled) settle();
  }, BOOT_MS);
  ctx.effect(() => () => {
    alive = false;
    clearTimeout(bootTimer);
    clearWaits();
    sideOwner = null;
  }, 'dsh-workbench: 左栏等待随客户端卸载');
  void readSidebarEdition().then((answer) => {
    if (!alive || answer === undefined) return;
    snapshot = answer;
    settle();
  });
}
