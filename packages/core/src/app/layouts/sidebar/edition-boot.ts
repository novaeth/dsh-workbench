import type { DshClientContext } from '@dsh-workbench/shared';
import type { SidebarEditionSnapshot } from '@/kernel/contract/sidebar-edition';
import { readSidebarEdition } from '@/shared/hooks/runtime/sidebar-edition';
import { planSidebarEdition } from './edition-plan';
import { runtimeSidebarEdition, setRuntimeSidebarEdition } from './edition';
import { missingDeclarations, SIDEBAR_OWNED_SLOTS } from './contract-guard';
import { installOrFallback } from './registration';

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
  const { ctx: ownerCtx, register } = sideOwner;
  const installed = installOrFallback({
    install: register,
    rollback: () => setRuntimeSidebarEdition('official'),
    onFailure: (error) => {
      console.error(`[dsh-workbench] 自定义左栏注册失败，已回到官方左栏：${error instanceof Error ? error.message : String(error)}`);
    },
  });
  if (!installed) return;
  setRetryCount(0);
  setRuntimeSidebarEdition('custom');
  const slots = ownerCtx.slots as unknown as { readonly spec?: (key: string) => unknown };
  const missing = missingDeclarations((key) => slots.spec?.(key), SIDEBAR_OWNED_SLOTS);
  if (missing.length > 0) {
    console.warn(`[dsh-workbench] 这些座没有注册成功：${missing.join('、')}。往这些座注册的插件不会收到回调；先查同一个座是否已被别的插件声明。`);
  }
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
