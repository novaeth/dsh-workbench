import { randomUUID } from 'node:crypto';
import type {
  LongTaskTreeChange,
  LongTaskTreeDefinition,
} from '../../../contract/long-task/tree.js';
import { nowIso } from '../../runtime/time.js';
import { LONG_TASK_TREE_RECENT_MS, validateDefinition, type LongTaskTreeOptions, type TreeNode, type TreeRun } from './types.js';

export abstract class TreeEngineBase<S> {
  key: string;
  stoppable: boolean;
  protected definition: LongTaskTreeDefinition<S>;
  protected readonly now: () => string;
  protected readonly nextId: () => string;
  protected readonly recentMs: number;
  protected readonly runs = new Map<string, TreeRun<S>>();
  protected readonly listeners = new Set<(change: LongTaskTreeChange) => void>();

  constructor(definition: LongTaskTreeDefinition<S>, options: LongTaskTreeOptions = {}) {
    validateDefinition(definition);
    this.definition = definition;
    this.key = definition.key;
    this.stoppable = definition.stoppable;
    this.now = options.now ?? nowIso;
    this.nextId = options.nextId ?? randomUUID;
    this.recentMs = options.recentMs ?? LONG_TASK_TREE_RECENT_MS;
  }

  rebind(definition: LongTaskTreeDefinition<S>): void {
    validateDefinition(definition);
    this.definition = definition;
    this.key = definition.key;
    this.stoppable = definition.stoppable;
  }
  protected touch(run: TreeRun<S>): void {
    run.at = this.now();
  }

  protected changed(run: TreeRun<S>, node: TreeNode): void {
    this.touch(run);
    this.refresh(run);
    this.notify(run, 'stage', node.id);
  }

  protected abstract refresh(run: TreeRun<S>): void;
  protected abstract notify(run: TreeRun<S>, kind: LongTaskTreeChange['kind'], stageId?: string, by?: string): void;
  protected abstract failNode(run: TreeRun<S>, node: TreeNode, why: string): void;
  protected abstract hasOpenChild(node: TreeNode): boolean;
  protected abstract hasFailedChild(node: TreeNode): boolean;
}
