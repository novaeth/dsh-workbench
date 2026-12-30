import type {
  LongTaskProgress,
  LongTaskSnapshot,
  LongTaskStage,
  LongTaskStageState,
  LongTaskTreeStatus,
  LongTaskWaitStats,
} from '../../../contract/long-task/tree.js';
import { waitOf } from './waiting.js';
import type { TreeNode, TreeRun } from './types.js';

export function derive(node: TreeNode): LongTaskStageState {
  if (node.own === 'failed' || node.own === 'stopped' || node.own === 'skipped') return node.own;
  const states = node.children.map((child) => derive(child));
  if (states.includes('failed')) return 'failed';
  if (states.includes('stopped')) return 'stopped';
  if (node.own === 'waiting' || states.includes('waiting')) return 'waiting';
  if (node.own === 'running' || states.includes('running')) return 'running';
  if (node.own === 'pending' && node.children.length === 0) return 'pending';
  if (node.own === 'pending') return 'pending';
  return 'done';
}

export function progressOf(node: TreeNode): LongTaskProgress {
  if (node.children.length === 0) {
    const state = derive(node);
    return { done: state === 'done' || state === 'skipped' ? 1 : 0, total: 1 };
  }
  let done = 0;
  let total = 0;
  for (const child of node.children) {
    const one = progressOf(child);
    done += one.done;
    total += one.total;
  }
  return { done, total };
}

export function statusOf<S>(run: TreeRun<S>): LongTaskTreeStatus {
  if (run.stopping) return 'stopping';
  const states = run.stages.map((node) => derive(node));
  if (states.includes('waiting')) return 'needs-human';
  if (states.includes('failed')) return 'failed';
  if (states.includes('running')) return 'running';
  if (states.includes('stopped')) return 'stopped';
  if (states.every((state) => state === 'done' || state === 'skipped')) return 'ok';
  return 'running';
}

export function hasOpenChild(node: TreeNode): boolean {
  for (const child of node.children) {
    const state = derive(child);
    if (state === 'pending' || state === 'running' || state === 'waiting') return true;
    if (hasOpenChild(child)) return true;
  }
  return false;
}

export function hasFailedChild(node: TreeNode): boolean {
  for (const child of node.children) {
    if (derive(child) === 'failed') return true;
    if (hasFailedChild(child)) return true;
  }
  return false;
}

export function stageOf(node: TreeNode): LongTaskStage {
  const handlers = node.handlers;
  return {
    id: node.id,
    title: node.title,
    state: derive(node),
    attempt: node.attempt,
    progress: progressOf(node),
    ...(node.startedAt === undefined ? {} : { startedAt: node.startedAt }),
    ...(node.endedAt === undefined ? {} : { endedAt: node.endedAt }),
    events: node.events.map((event) => ({ ...event })),
    artifacts: [...node.artifacts],
    links: [...node.links],
    ...(node.intervention === undefined ? {} : { intervention: node.intervention }),
    ...(handlers?.recheck === undefined ? {} : { resumable: true }),
    ...(handlers?.answer === undefined ? {} : { answerable: true }),
    ...(node.wait === undefined ? {} : { wait: waitOf(node) }),
    ...(node.waitSeq === undefined ? {} : { waitSeq: node.waitSeq }),
    ...(node.why === undefined ? {} : { why: node.why }),
    children: node.children.map((child) => stageOf(child)),
  };
}

export function snapshotOf<S>(run: TreeRun<S>): LongTaskSnapshot {
  let done = 0;
  let total = 0;
  for (const node of run.stages) {
    const one = progressOf(node);
    done += one.done;
    total += one.total;
  }
  const stats = waitStatsOf(run);
  return {
    id: run.id,
    key: run.key,
    workspace: run.workspace,
    target: run.target,
    ...(run.headline === undefined ? {} : { headline: run.headline }),
    status: run.status,
    progress: { done, total },
    stages: run.stages.map((node) => stageOf(node)),
    startedAt: run.startedAt,
    at: run.at,
    ...(run.session === undefined ? {} : { session: run.session }),
    seen: run.seen,
    ...(stats === undefined ? {} : { waitStats: stats }),
  };
}

function waitStatsOf<S>(run: TreeRun<S>): LongTaskWaitStats | undefined {
  const stats = run.waitStats;
  const counted = Object.values(stats).some((value) => value > 0);
  if (counted || run.stages.some((node) => hasWait(node))) return { ...stats };
  return undefined;
}

function hasWait(node: TreeNode): boolean {
  return node.wait !== undefined || node.children.some((child) => hasWait(child));
}