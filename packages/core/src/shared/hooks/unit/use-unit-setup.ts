import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { UnitSetup } from '@dsh-workbench/shared';
import { createUnitSetupMachine, type UseUnitSetupOptions } from './unit-setup-machine';

export type { UseUnitSetupOptions } from './unit-setup-machine';

/**
 * 初始化的那台状态机：读配置定相位、按步走、每步可存、完成进主页、`edit` 模式一次存全量。
 * @param options.steps - 步骤；每步给 `render`、可选的 `canLeave` / `next` / `submit`。
 * @param options.read - 读一次配置：`configured` 为真表示已配置（相位直接到 `ready`）；不给就直接进 `needs-setup`。
 * @param options.initialValues - 没有 `read` 时的初始值（编辑当前配置的常见接法）。
 * @param options.write - `edit` 模式存全量时用；不给则 `saveAll` 无效。
 * @param options.initialStep - 未配置时从哪一步开始；不给用第一步。
 * @param options.onReady - 相位到 `ready` 时回调（含配置已存在的那次读）。
 * @param options.onSaved - `saveAll` 写成功时回调。
 * @returns 相位、当前步、值、忙碌/错误与几个动作。
 */
export function useUnitSetup(options: UseUnitSetupOptions): UnitSetup {
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });
  const [machine] = useState(() =>
    createUnitSetupMachine({
      get steps() {
        return latest.current.steps;
      },
      get read() {
        return latest.current.read;
      },
      get initialValues() {
        return latest.current.initialValues;
      },
      get write() {
        return latest.current.write;
      },
      get initialStep() {
        return latest.current.initialStep;
      },
      get onReady() {
        return latest.current.onReady;
      },
      get onSaved() {
        return latest.current.onSaved;
      },
    }),
  );
  const state = useSyncExternalStore(machine.subscribe, machine.snapshot, machine.snapshot);
  const steps = options.steps;
  const step = steps.find((candidate) => candidate.id === state.stepId);
  const index = steps.findIndex((candidate) => candidate.id === state.stepId);
  const canLeave = step?.canLeave?.(state.values) ?? true;
  const view = {
    phase: state.phase,
    steps,
    step,
    values: state.values,
    busy: state.busy,
    error: state.error,
    canLeave,
    canBack: index > 0,
  };
  useEffect(() => {
    machine.start();
  }, [machine]);
  return {
    ...view,
    setValues: machine.setValues,
    next: () => {
      machine.next(view);
    },
    back: () => {
      machine.back(view);
    },
    retry: machine.retry,
    saveAll: () => {
      machine.saveAll(view);
    },
  };
}
