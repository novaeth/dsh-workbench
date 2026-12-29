import type {
  SetupPhase,
  SetupSnapshot,
  SetupStep,
  SetupWriteResult,
} from '@dsh-workbench/shared';

/**
 * `useUnitSetup` 的入参：步骤、读配置、写配置与两个回调。
 */
export interface UseUnitSetupOptions {
  /** 步骤；每步给 `render`，可选的 `canLeave` / `next` / `submit`。 */
  readonly steps: readonly SetupStep[];
  /** 读一次配置；`configured` 为真表示已配置（相位直接到 `ready`）；不给就直接进 `needs-setup`。 */
  readonly read?: (() => Promise<SetupSnapshot>) | undefined;
  /** 没有 `read` 时的初始值（编辑当前配置的常见接法）。 */
  readonly initialValues?: Readonly<Record<string, unknown>> | undefined;
  /** `edit` 模式存全量时用；不给则 `saveAll` 无效。 */
  readonly write?:
    | ((values: Readonly<Record<string, unknown>>) => Promise<SetupWriteResult>)
    | undefined;
  /** 未配置时从哪一步开始；不给用第一步。 */
  readonly initialStep?: ((snapshot: SetupSnapshot) => string) | undefined;
  /** 相位到 `ready` 时回调（含配置已存在的那次读）。 */
  readonly onReady?: ((snapshot: SetupSnapshot) => void) | undefined;
  /** `saveAll` 写成功时回调。 */
  readonly onSaved?: (() => void) | undefined;
}

export interface UnitSetupMachineSnapshot {
  readonly phase: SetupPhase;
  readonly stepId: string;
  readonly values: Readonly<Record<string, unknown>>;
  readonly busy: boolean;
  readonly error: string | null;
}

export interface UnitSetupMachineView {
  readonly phase: SetupPhase;
  readonly steps: readonly SetupStep[];
  readonly step: SetupStep | undefined;
  readonly values: Readonly<Record<string, unknown>>;
  readonly busy: boolean;
  readonly error: string | null;
  readonly canLeave: boolean;
  readonly canBack: boolean;
}

export interface UnitSetupMachine {
  snapshot(): UnitSetupMachineSnapshot;
  view(): UnitSetupMachineView;
  subscribe(listener: () => void): () => void;
  start(): void;
  retry(): void;
  next(view?: UnitSetupMachineView): void;
  back(view?: UnitSetupMachineView): void;
  saveAll(view?: UnitSetupMachineView): void;
  setValues(values: Record<string, unknown>): void;
}

type State = UnitSetupMachineSnapshot;

export function createUnitSetupMachine(options: UseUnitSetupOptions): UnitSetupMachine {
  let state: State = {
    phase: options.read === undefined ? 'needs-setup' : 'checking',
    stepId: options.steps[0]?.id ?? '',
    values: { ...(options.initialValues ?? {}) },
    busy: false,
    error: null,
  };
  let ticket = 0;
  let cached: State = state;
  const listeners = new Set<() => void>();

  function snapshot(): State {
    return cached;
  }

  function update(patch: Partial<State>): void {
    const next: State = { ...state, ...patch };
    if (
      next.phase === state.phase &&
      next.stepId === state.stepId &&
      next.values === state.values &&
      next.busy === state.busy &&
      next.error === state.error
    ) {
      return;
    }
    state = next;
    cached = state;
    for (const listener of [...listeners]) listener();
  }

  function viewOf(current: State): UnitSetupMachineView {
    const steps = options.steps;
    const step = steps.find((candidate) => candidate.id === current.stepId);
    const index = steps.findIndex((candidate) => candidate.id === current.stepId);
    const canLeave = step?.canLeave?.(current.values) ?? true;
    return {
      phase: current.phase,
      steps,
      step,
      values: current.values,
      busy: current.busy,
      error: current.error,
      canLeave,
      canBack: index > 0,
    };
  }

  function view(): UnitSetupMachineView {
    return viewOf(state);
  }

  function load(): void {
    const currentRead = options.read;
    if (currentRead === undefined) return;
    const currentTicket = ticket + 1;
    ticket = currentTicket;
    update({ phase: 'checking', error: null });
    void currentRead()
      .then((read) => {
        if (ticket !== currentTicket) return;
        update({ values: { ...(read.values ?? {}) } });
        if (read.configured) {
          update({ phase: 'ready' });
          options.onReady?.(read);
          return;
        }
        const steps = options.steps;
        const wanted = options.initialStep?.(read) ?? steps[0]?.id ?? '';
        const chosen = steps.some((step) => step.id === wanted) ? wanted : (steps[0]?.id ?? '');
        update({ stepId: chosen, phase: 'needs-setup' });
      })
      .catch((caught: unknown) => {
        if (ticket !== currentTicket) return;
        update({ error: messageOf(caught), phase: 'blocked' });
      });
  }

  function start(): void {
    if (options.read === undefined) return;
    void Promise.resolve().then(load);
  }

  function next(rendered?: UnitSetupMachineView): void {
    const current = rendered ?? viewOf(state);
    const step = current.step;
    if (step === undefined || current.busy || !current.canLeave) return;
    update({ busy: true, error: null });
    void (async () => {
      try {
        if (step.submit !== undefined) {
          const result = await step.submit(current.values);
          if (!result.ok) {
            update({ error: result.message });
            return;
          }
        }
        const target = step.next === undefined ? nextId(current.steps, step.id) : step.next(current.values);
        if (target === null) {
          update({ phase: 'ready' });
          return;
        }
        update({ stepId: target });
      } catch (caught) {
        update({ error: messageOf(caught) });
      } finally {
        update({ busy: false });
      }
    })();
  }

  function back(rendered?: UnitSetupMachineView): void {
    const current = rendered ?? viewOf(state);
    const id = current.step?.id;
    if (id === undefined) return;
    const index = current.steps.findIndex((candidate) => candidate.id === id);
    if (index <= 0) return;
    const previous = current.steps[index - 1];
    if (previous !== undefined) update({ stepId: previous.id });
  }

  function saveAll(rendered?: UnitSetupMachineView): void {
    const current = rendered ?? viewOf(state);
    const write = options.write;
    if (write === undefined || current.busy) return;
    update({ busy: true, error: null });
    void write(current.values)
      .then((result) => {
        if (!result.ok) {
          update({ error: result.message });
          return;
        }
        update({ phase: 'ready' });
        options.onSaved?.();
      })
      .catch((caught: unknown) => {
        update({ error: messageOf(caught) });
      })
      .finally(() => {
        update({ busy: false });
      });
  }

  return {
    snapshot,
    view,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    start,
    retry: load,
    next,
    back,
    saveAll,
    setValues(values) {
      update({ values });
    },
  };
}

function nextId(steps: readonly SetupStep[], id: string): string | null {
  const at = steps.findIndex((step) => step.id === id);
  if (at < 0 || at >= steps.length - 1) return null;
  return steps[at + 1]?.id ?? null;
}

function messageOf(caught: unknown): string {
  return caught instanceof Error ? caught.message : String(caught);
}
