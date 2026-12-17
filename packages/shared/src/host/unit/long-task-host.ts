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

export function sharedLongTaskTreeRegistry<S>(
  scope: string,
  key: string,
  definition: LongTaskTreeDefinition<S>,
  options?: LongTaskTreeOptions,
): LongTaskTreeRegistry<S> {
  const store = globalThis as unknown as Record<symbol, LongTaskTreeRegistry<S> | undefined>;
  const slot = Symbol.for(`dsh-workbench:long-task-tree:${scope}:${key}`);
  const existing = store[slot];
  if (existing !== undefined) {
    existing.rebind(definition);
    return existing;
  }
  const created = createLongTaskTreeRegistry(definition, options);
  store[slot] = created;
  return created;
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
  readonly scope: string;
  readonly unit: string;
  readonly bump: (facts: readonly string[]) => void;
  readonly notifyTree?: ((change: LongTaskTreeChange) => void) | undefined;
  readonly tree?: LongTaskTreeOptions | undefined;
}): { readonly host: LongTaskHost; dispose(): void } {
  const offs: Array<() => void> = [];
  const trees = new Set<TreeHandle>();
  return {
    host: {
      define(definition) {
        const registry = sharedLongTaskTreeRegistry(
          options.scope,
          `${options.unit}:${definition.key}`,
          definition,
          options.tree,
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
    },
  };
}
