import { runsRouteOf } from '../../contract/long-task.js';
import { createLongTaskRegistry, type LongTaskBase, type LongTaskChange, type LongTaskDeps, type LongTaskRegistry } from './long-task.js';
import { createLongTaskTreeRegistry } from './long-task-tree.js';
import type {
  LongTaskSnapshot,
  LongTaskTreeChange,
  LongTaskTreeDefinition,
  LongTaskTreeRegistry,
} from '../../contract/long-task-tree.js';

function isRegistry(value: unknown): value is LongTaskRegistry<LongTaskBase> {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<LongTaskRegistry<LongTaskBase>>;
  return (
    typeof candidate.start === 'function' &&
    typeof candidate.current === 'function' &&
    typeof candidate.snapshot === 'function' &&
    typeof candidate.onChange === 'function'
  );
}

export function sharedLongTaskRegistry<S extends LongTaskBase>(
  scope: string,
  key: string,
  deps: LongTaskDeps<S>,
): LongTaskRegistry<S> {
  const store = globalThis as unknown as Record<symbol, LongTaskRegistry<LongTaskBase> | undefined>;
  const slot = Symbol.for(`dsh-workbench:long-task:${scope}:${key}`);
  const existing = store[slot];
  if (existing !== undefined && isRegistry(existing)) {
    existing.rebind?.(deps as LongTaskDeps<LongTaskBase>);
    return existing as unknown as LongTaskRegistry<S>;
  }
  const created = createLongTaskRegistry(deps);
  store[slot] = created as unknown as LongTaskRegistry<LongTaskBase>;
  return created;
}

export function sharedLongTaskTreeRegistry<S>(
  scope: string,
  key: string,
  definition: LongTaskTreeDefinition<S>,
): LongTaskTreeRegistry<S> {
  const store = globalThis as unknown as Record<symbol, LongTaskTreeRegistry<S> | undefined>;
  const slot = Symbol.for(`dsh-workbench:long-task-tree:${scope}:${key}`);
  const existing = store[slot];
  if (existing !== undefined) {
    existing.rebind(definition);
    return existing;
  }
  const created = createLongTaskTreeRegistry(definition);
  store[slot] = created;
  return created;
}

/** 一个单元的长任务入口：按 key 建注册表。 */
export interface LongTaskHost {
  /** key 是模块内稳定的标识；run / view 必给，recheck / answer 决定行上有没有恢复与回执。 */
  create<S extends LongTaskBase>(options: { readonly key: string } & LongTaskDeps<S>): LongTaskRegistry<S>;
  /** 用阶段树定义一个任务；返回这张注册表。 */
  define<S>(definition: LongTaskTreeDefinition<S>): LongTaskTreeRegistry<S>;
  /** 本单元所有 define 出来的树快照（活着的 + 收尾窗口内）。 */
  treeSnapshots(): readonly LongTaskSnapshot[];
}

export function createLongTaskHost(options: {
  readonly scope: string;
  readonly unit: string;
  readonly bump: (facts: readonly string[]) => void;
  readonly notify?: ((change: LongTaskChange<LongTaskBase>) => void) | undefined;
  readonly notifyTree?: ((change: LongTaskTreeChange) => void) | undefined;
}): { readonly host: LongTaskHost; dispose(): void } {
  const offs: Array<() => void> = [];
  const trees = new Set<{ recent(): readonly LongTaskSnapshot[] }>();
  return {
    host: {
      create(createOptions) {
        const { key, facts, ...deps } = createOptions;
        const registry = sharedLongTaskRegistry(options.scope, `${options.unit}:${key}`, deps);
        offs.push(
          registry.onChange((change) => {
            const named = [runsRouteOf(options.unit), ...(facts?.(change) ?? [])];
            options.bump([...new Set(named)]);
            options.notify?.(change);
          }),
        );
        return registry;
      },
      define(definition) {
        const registry = sharedLongTaskTreeRegistry(
          options.scope,
          `${options.unit}:${definition.key}`,
          definition,
        );
        offs.push(
          registry.onChange((change) => {
            options.bump([runsRouteOf(options.unit)]);
            options.notifyTree?.(change);
          }),
        );
        trees.add(registry);
        return registry;
      },
      treeSnapshots() {
        return [...trees].flatMap((runs) => runs.recent());
      },
    },
    dispose() {
      for (const off of offs.splice(0)) off();
      trees.clear();
    },
  };
}
