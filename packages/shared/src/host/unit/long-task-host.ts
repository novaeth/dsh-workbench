import { runsRouteOf } from '../../contract/long-task/tree.js';
import { createLongTaskTreeRegistry } from './long-task-tree.js';
import type { LongTaskTreeOptions } from './long-task-tree/types.js';
import type {
  LongTaskSnapshot,
  LongTaskTreeActions,
  LongTaskTreeChange,
  LongTaskTreeDefinition,
  LongTaskTreeRegistry,
} from '../../contract/long-task/tree.js';

export interface LongTaskRegistryPort {
  registryFor<S>(
    unit: string,
    key: string,
    definition: LongTaskTreeDefinition<S>,
    options?: LongTaskTreeOptions,
  ): LongTaskTreeRegistry<S>;
}

export function createLongTaskRegistryPort(): LongTaskRegistryPort & { dispose(): void } {
  const entries = new Map<string, LongTaskTreeRegistry<unknown>>();
  return {
    registryFor<S>(
      unit: string,
      key: string,
      definition: LongTaskTreeDefinition<S>,
      options?: LongTaskTreeOptions,
    ) {
      const slot = `${unit}:${key}`;
      const existing = entries.get(slot);
      if (existing !== undefined) {
        const registry = existing as unknown as LongTaskTreeRegistry<S>;
        registry.rebind(definition);
        return registry;
      }
      const created = createLongTaskTreeRegistry(definition, options);
      entries.set(slot, created as unknown as LongTaskTreeRegistry<unknown>);
      return created;
    },
    dispose() {
      entries.clear();
    },
  };
}

/** 一个单元的树读口与动作口：所有 define 出来的注册表收在一处。 */
export interface LongTaskTreeRuns extends LongTaskTreeActions {
  current(workspace: string): readonly LongTaskSnapshot[];
  snapshot(id: string): LongTaskSnapshot | null;
  stoppableOf(id: string): boolean;
}

interface TreeHandle extends Omit<LongTaskTreeRuns, 'stoppableOf'> {
  readonly stoppable: boolean;
}

/** 一个单元的长任务入口：按 key 建注册表。 */
export interface LongTaskHost {
  /** 用阶段树定义一个任务；返回这张注册表。 */
  define<S>(definition: LongTaskTreeDefinition<S>): LongTaskTreeRegistry<S>;
  /** 本单元所有 define 出来的树快照（活着的 + 收尾窗口内）。 */
  treeSnapshots(): readonly LongTaskSnapshot[];
  /** 本单元所有树的读口与动作口；外壳与 <unit>/runs 走它。 */
  runs(): LongTaskTreeRuns;
}

export function createLongTaskHost(options: {
  readonly unit: string;
  readonly bump: (facts: readonly string[]) => void;
  readonly notifyTree?: ((change: LongTaskTreeChange) => void) | undefined;
  readonly tree?: LongTaskTreeOptions | undefined;
  readonly registries?: LongTaskRegistryPort | undefined;
}): { readonly host: LongTaskHost; dispose(): void } {
  const offs: Array<() => void> = [];
  const trees = new Set<TreeHandle>();
  const local = createLongTaskRegistryPort();
  const registries = options.registries ?? local;
  return {
    host: {
      define(definition) {
        const registry = registries.registryFor(options.unit, definition.key, definition, options.tree);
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
      runs() {
        const find = (id: string): TreeHandle | undefined => {
          for (const tree of trees) {
            if (tree.snapshot(id) !== null) return tree;
          }
          return undefined;
        };
        return {
          recent: () => [...trees].flatMap((tree) => tree.recent()),
          current: (workspace) => [...trees].flatMap((tree) => tree.current(workspace)),
          snapshot: (id) => find(id)?.snapshot(id) ?? null,
          stop: (id, by) => find(id)?.stop(id, by) ?? false,
          seen: (id) => find(id)?.seen(id) ?? false,
          recheck: (id, stageId) => find(id)?.recheck(id, stageId) ?? false,
          probe: (id, stageId) => find(id)?.probe?.(id, stageId) ?? null,
          confirm: (id, stageId) => find(id)?.confirm?.(id, stageId) ?? false,
          answer: (id, stageId, values) => find(id)?.answer(id, stageId, values) ?? false,
          stoppableOf: (id) => find(id)?.stoppable === true,
        };
      },
    },
    dispose() {
      for (const off of offs.splice(0)) off();
      trees.clear();
      if (options.registries === undefined) local.dispose();
    },
  };
}
