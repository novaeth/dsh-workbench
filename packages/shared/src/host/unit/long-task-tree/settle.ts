import { epochOf } from '../../runtime/time.js';
import { TreeEngineSnapshot } from './snapshot.js';
import type { TreeNode, TreeRun } from './types.js';

export abstract class TreeEngineSettle<S> extends TreeEngineSnapshot<S> {
  protected settle(run: TreeRun<S>): void {
    if (run.settled) return;
    run.settled = true;
    if (run.stopping) {
      this.stopActive(run.stages);
      run.status = 'stopped';
    } else {
      run.status = this.statusOf(run);
    }
    this.clearWaits(run.stages);
    run.settledAt = epochOf(this.now());
    this.touch(run);
    this.notify(run, 'settle');
  }

  protected stopActive(nodes: readonly TreeNode[]): void {
    for (const node of nodes) {
      this.clearWait(node);
      const state = this.derive(node);
      if (state === 'running' || state === 'waiting') {
        node.own = 'stopped';
        node.endedAt = this.now();
        node.intervention = undefined;
        node.handlers = undefined;
      }
      this.stopActive(node.children);
    }
  }


}
