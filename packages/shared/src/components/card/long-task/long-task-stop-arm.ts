import { useCallback, useEffect, useState } from 'react';
import {
  LONG_TASK_STOP_ARM_MS,
  longTaskStopPress,
  longTaskStopStage,
  type LongTaskStopStage,
} from '../../../contract/long-task/tree.js';
import { systemTimers, type TimerFns } from '../../../lib/timers.js';

/**
 * 停止钮的「上膛」状态：按第一下上膛，三秒后自己落膛，失焦 / 离开也落膛。
 */
export interface LongTaskStopArm {
  readonly armed: boolean;
  arm: () => void;
  disarm: () => void;
}

/**
 * 可直接摊到 button 上的停止钮属性：点击走两按状态机，失焦落膛，在飞时禁用。
 */
export interface LongTaskStopBinding {
  readonly onClick: () => void;
  readonly onBlur: () => void;
  readonly disabled: boolean;
  readonly 'data-stop-state': LongTaskStopStage;
}

/**
 * 一个停止钮的全部控制状态：档位、是否上膛、以及交给按钮的绑定属性。
 */
export interface LongTaskStopControl {
  readonly armed: boolean;
  readonly stage: LongTaskStopStage;
  readonly bind: LongTaskStopBinding;
}

/**
 * 两按停止钮共用的上膛计时器：行与详情各画自己的钮，计时只写这一份。
 * @param timers - 计时器接缝；缺省用系统时钟。
 * @returns 上膛状态与两个动作。
 */
export function useLongTaskStopArm(timers: TimerFns = systemTimers): LongTaskStopArm {
  const [armed, setArmed] = useState(false);
  const arm = useCallback(() => setArmed(true), []);
  const disarm = useCallback(() => setArmed(false), []);
  useEffect(() => {
    if (!armed) return undefined;
    const timer = timers.setTimeout(() => setArmed(false), LONG_TASK_STOP_ARM_MS);
    return () => timers.clearTimeout(timer);
  }, [armed, timers]);
  return { armed, arm, disarm };
}

/**
 * 两按停止钮的统一控制：三档状态机、三秒 / 失焦落膛、busy 禁用、按钮绑定属性。
 * @param input.busy - 这一趟的停止请求正在飞；在飞时按钮禁用且按键无效。
 * @param input.onStop - 上膛后再按一下时发出的停止请求。
 * @param input.timers - 计时器接缝；缺省用系统时钟。
 * @returns 当前档位、是否上膛与可直接摊到按钮上的属性。
 */
export function useLongTaskStopControl(input: {
  readonly busy: boolean;
  readonly onStop: () => void;
  readonly timers?: TimerFns | undefined;
}): LongTaskStopControl {
  const { armed, arm, disarm } = useLongTaskStopArm(input.timers);
  const { busy, onStop } = input;
  const stage = longTaskStopStage({ armed, busy });
  const onClick = useCallback(() => {
    const press = longTaskStopPress(longTaskStopStage({ armed, busy }));
    if (press === 'ignore') return;
    if (press === 'arm') {
      arm();
      return;
    }
    disarm();
    onStop();
  }, [armed, busy, arm, disarm, onStop]);
  return {
    armed,
    stage,
    bind: { onClick, onBlur: disarm, disabled: busy, 'data-stop-state': stage },
  };
}

/**
 * 停止钮的 aria-label 取值规则：上膛时用确认态那句，否则用平时那句。
 * @param state.armed - 这一颗钮是否已上膛。
 * @param state.label - 平时那句 aria-label。
 * @param state.armedLabel - 上膛后那句 aria-label。
 * @returns 应当挂到按钮上的 aria-label。
 */
export function longTaskStopAriaLabel(state: {
  readonly armed: boolean;
  readonly label: string;
  readonly armedLabel: string;
}): string {
  return state.armed ? state.armedLabel : state.label;
}
