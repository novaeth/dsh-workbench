import { messageOf } from '@dsh-workbench/shared';
import type { DshClientContext } from '@dsh-workbench/shared';
import { SIDEBAR_CHILD_SLOTS, SIDEBAR_FACTORY_CHILD_SLOTS } from '@dsh-workbench/shared';
import type { SidebarEdition, SidebarEditionSnapshot } from '@dsh-workbench/shared/contract/protocol/sidebar-edition';
import { readSidebarEdition } from '@/shared/hooks/runtime/sidebar-edition';
import { runtimeSidebarEdition, setRuntimeSidebarEdition } from './edition';

const RETRY_KEY = 'dsh-workbench.sidebar-edition-retry';
const WAIT_MS = 2500;
const BOOT_MS = 1200;
const CUSTOM_RELOADS = 2;
const OFFICIAL_RELOADS = 3;

export interface SidebarEditionRetryStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface SidebarEditionTimers {
  setTimeout(callback: () => void, delayMs: number): unknown;
  clearTimeout(handle: unknown): void;
  setInterval(callback: () => void, delayMs: number): unknown;
  clearInterval(handle: unknown): void;
}

export interface SidebarEditionBootDeps {
  readonly ctx: DshClientContext;
  readonly register: () => void;
  readonly read?: (() => Promise<SidebarEditionSnapshot | undefined>) | undefined;
  readonly storage?: SidebarEditionRetryStore | undefined;
  readonly reload?: (() => void) | undefined;
  readonly timers?: SidebarEditionTimers | undefined;
}

export interface SidebarEditionBoot {
  start(): void;
  dispose(): void;
}

const SIDEBAR_OWNED_SLOTS: readonly string[] = [
  'sidebar',
  ...Object.keys(SIDEBAR_CHILD_SLOTS),
  ...Object.values(SIDEBAR_FACTORY_CHILD_SLOTS).flatMap((children) => Object.keys(children)),
];

function defaultStorage(): SidebarEditionRetryStore | undefined {
  try {
    return globalThis.sessionStorage ?? undefined;
  } catch {
    return undefined;
  }
}

function defaultReload(): void {
  try {
    globalThis.location?.reload();
  } catch {
    return;
  }
}

const globalTimers: SidebarEditionTimers = {
  setTimeout(callback, delayMs) {
    return globalThis.setTimeout(callback, delayMs);
  },
  clearTimeout(handle) {
    globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>);
  },
  setInterval(callback, delayMs) {
    return globalThis.setInterval(callback, delayMs);
  },
  clearInterval(handle) {
    globalThis.clearInterval(handle as ReturnType<typeof setInterval>);
  },
};

function officialPresentOf(ctx: DshClientContext): boolean {
  return (ctx.slots.entriesOfSlot?.('sidebar') ?? []).length > 0;
}

function planOf(preferred: SidebarEdition, officialPresent: boolean): 'keep-official' | 'register-own' | 'wait-custom' | 'wait-official' {
  if (preferred === 'custom') return officialPresent ? 'wait-custom' : 'register-own';
  return officialPresent ? 'keep-official' : 'wait-official';
}

function missingDeclarationsOf(ctx: DshClientContext): readonly string[] {
  const slots = ctx.slots as unknown as { readonly spec?: (key: string) => unknown };
  return SIDEBAR_OWNED_SLOTS.filter((key) => slots.spec?.(key) === undefined);
}

function installOrFallback(intent: { install(): void; rollback(): void; onFailure(error: unknown): void }): boolean {
  try {
    intent.install();
    return true;
  } catch (error) {
    try {
      intent.rollback();
    } catch {
      intent.onFailure(error);
      return false;
    }
    intent.onFailure(error);
    return false;
  }
}

export function createSidebarEditionBoot(input: SidebarEditionBootDeps): SidebarEditionBoot {
  const { ctx, register } = input;
  const read = input.read ?? (() => readSidebarEdition());
  const storage = input.storage ?? defaultStorage();
  const reload = input.reload ?? defaultReload;
  const timers = input.timers ?? globalTimers;

  let alive = false;
  let started = false;
  let waitStop: (() => void) | null = null;
  let waitPoll: unknown = null;
  let waitTimer: unknown = null;
  let bootTimer: unknown = null;

  function retryCount(): number {
    try {
      return Number(storage?.getItem(RETRY_KEY) ?? '0') || 0;
    } catch {
      return 0;
    }
  }

  function setRetryCount(value: number): void {
    try {
      if (value <= 0) storage?.removeItem(RETRY_KEY);
      else storage?.setItem(RETRY_KEY, String(value));
    } catch {
      return;
    }
  }

  function clearWaits(): void {
    waitStop?.();
    waitStop = null;
    if (waitPoll !== null) {
      timers.clearInterval(waitPoll);
      waitPoll = null;
    }
    if (waitTimer !== null) {
      timers.clearTimeout(waitTimer);
      waitTimer = null;
    }
  }

  function registerOwn(): void {
    if (!alive) return;
    const installed = installOrFallback({
      install: register,
      rollback: () => setRuntimeSidebarEdition('official'),
      onFailure: (error) => {
        console.error(`[dsh-workbench] 自定义左栏注册失败，已回到官方左栏：${messageOf(error)}`);
      },
    });
    if (!installed) return;
    setRetryCount(0);
    setRuntimeSidebarEdition('custom');
    const missing = missingDeclarationsOf(ctx);
    if (missing.length > 0) {
      console.warn(`[dsh-workbench] 这些座没有注册成功：${missing.join('、')}。往这些座注册的插件不会收到回调；先查同一个座是否已被别的插件声明。`);
    }
  }

  function watchSidebar(done: () => boolean): void {
    waitStop = ctx.slots.subscribe('sidebar', () => {
      if (done()) clearWaits();
    });
    waitPoll = timers.setInterval(() => {
      if (done()) clearWaits();
    }, 100);
  }

  function armCustomWait(): void {
    clearWaits();
    if (!officialPresentOf(ctx)) {
      registerOwn();
      return;
    }
    watchSidebar(() => {
      if (officialPresentOf(ctx)) return false;
      registerOwn();
      return true;
    });
    waitTimer = timers.setTimeout(() => {
      clearWaits();
      if (!officialPresentOf(ctx)) {
        registerOwn();
        return;
      }
      if (retryCount() < CUSTOM_RELOADS) {
        setRetryCount(retryCount() + 1);
        reload();
      }
    }, WAIT_MS);
  }

  function armOfficialWait(): void {
    clearWaits();
    if (officialPresentOf(ctx)) {
      setRetryCount(0);
      return;
    }
    watchSidebar(() => {
      if (!officialPresentOf(ctx)) return false;
      setRetryCount(0);
      return true;
    });
    waitTimer = timers.setTimeout(() => {
      clearWaits();
      if (officialPresentOf(ctx)) {
        setRetryCount(0);
        return;
      }
      if (retryCount() < OFFICIAL_RELOADS) {
        setRetryCount(retryCount() + 1);
        reload();
      }
    }, WAIT_MS);
  }

  function settle(snapshot: SidebarEditionSnapshot | undefined): void {
    if (!alive) return;
    if (snapshot === undefined) {
      if (officialPresentOf(ctx)) return;
      registerOwn();
      return;
    }
    if (runtimeSidebarEdition() !== snapshot.edition) setRuntimeSidebarEdition(snapshot.edition);
    const plan = planOf(snapshot.preferred, officialPresentOf(ctx));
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
    armOfficialWait();
  }

  function dispose(): void {
    if (!alive && !started) return;
    alive = false;
    started = false;
    if (bootTimer !== null) {
      timers.clearTimeout(bootTimer);
      bootTimer = null;
    }
    clearWaits();
  }

  return {
    start() {
      if (started) return;
      started = true;
      alive = true;
      let settled = false;
      let snapshot: SidebarEditionSnapshot | undefined;
      bootTimer = timers.setTimeout(() => {
        if (settled) return;
        settled = true;
        settle(snapshot);
      }, BOOT_MS);
      ctx.effect(() => () => dispose(), 'dsh-workbench: 左栏等待随客户端卸载');
      void read().then((answer) => {
        if (!alive || answer === undefined) return;
        settled = true;
        snapshot = answer;
        settle(answer);
      });
    },
    dispose,
  };
}
