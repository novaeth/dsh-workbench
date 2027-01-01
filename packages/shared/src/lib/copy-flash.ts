import { useCallback, useEffect, useRef, useState } from 'react';
import { writeClipboard } from '@deepseek-ai/dsh-client-ui-primitives';
import { armTimer, cancelTimer, createTimerSlot, systemTimers, type TimerFns } from './timers.js';

export const COPIED_MS = 1500;

export interface CopyFlash {
  copy(text: string, onCopied: (copied: boolean) => void): void;
  dispose(): void;
}

/**
 * 「复制一下、按钮亮一会儿再复原」这件小事的计时器：组件只负责把结果写进自己的状态。
 * @param ms - 「已复制」亮多久（毫秒）。
 * @param timers - 计时器接缝；缺省用系统时钟。
 * @returns `copy` 成功后先给 `true`，到点再给 `false`；`dispose` 清掉未到点的计时器。
 */
export function createCopyFlash(ms: number = COPIED_MS, timers: TimerFns = systemTimers): CopyFlash {
  const slot = createTimerSlot();
  const clear = (): void => {
    cancelTimer(slot, (handle) => timers.clearTimeout(handle));
  };
  return {
    copy(text, onCopied) {
      void writeClipboard(text).then((ok) => {
        if (!ok) return;
        onCopied(true);
        clear();
        armTimer(slot, (run, delay) => timers.setTimeout(run, delay), ms, () => onCopied(false));
      });
    },
    dispose: clear,
  };
}

export interface CopyFlashKeys<T extends string = string> {
  readonly copied: T | null;
  copy(key: T, text: string): void;
}

/**
 * 函数组件用的复制反馈：调用点只报「亮着的是哪个键」，计时、取消与卸载清理都归这里。
 * @param ms - 「已复制」亮多久（毫秒）。
 * @param timers - 计时器接缝；缺省用系统时钟。
 * @returns 当前亮着的键与发起复制的 `copy(key, text)`。
 */
export function useCopyFlash<T extends string = string>(ms: number = COPIED_MS, timers: TimerFns = systemTimers): CopyFlashKeys<T> {
  const [copied, setCopied] = useState<T | null>(null);
  const flash = useRef<CopyFlash | null>(null);
  if (flash.current === null) flash.current = createCopyFlash(ms, timers);
  const copy = useCallback((key: T, text: string): void => {
    flash.current?.copy(text, (on) => setCopied(on ? key : null));
  }, []);
  useEffect(() => () => flash.current?.dispose(), []);
  return { copied, copy };
}
