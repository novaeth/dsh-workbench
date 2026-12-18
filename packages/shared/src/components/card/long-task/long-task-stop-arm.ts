import { useCallback, useEffect, useState } from 'react';
import { LONG_TASK_STOP_ARM_MS } from '../../../contract/long-task/tree.js';

/**
 * 停止钮的「上膛」状态：按第一下上膛，三秒后自己落膛，失焦 / 离开也落膛。
 */
export interface LongTaskStopArm {
  readonly armed: boolean;
  arm: () => void;
  disarm: () => void;
}

/**
 * 两按停止钮共用的上膛计时器：行与详情各画自己的钮，计时只写这一份。
 * @returns 上膛状态与两个动作。
 */
export function useLongTaskStopArm(): LongTaskStopArm {
  const [armed, setArmed] = useState(false);
  const arm = useCallback(() => setArmed(true), []);
  const disarm = useCallback(() => setArmed(false), []);
  useEffect(() => {
    if (!armed) return undefined;
    const timer = setTimeout(() => setArmed(false), LONG_TASK_STOP_ARM_MS);
    return () => clearTimeout(timer);
  }, [armed]);
  return { armed, arm, disarm };
}
