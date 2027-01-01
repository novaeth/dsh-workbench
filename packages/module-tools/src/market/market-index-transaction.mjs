import {
  assertIndexClean,
  forgetIndexedVersion as forgetIndexedVersionShared,
  indexCurrentBranch,
  indexWorktreeOf,
  openIndexWorkspace as openIndexWorkspaceShared,
  pushIndexCommit as pushIndexCommitShared,
  remoteHeadOf as remoteHeadOfShared,
  syncIndexWorkspace as syncIndexWorkspaceShared,
  tailOf,
  verifyIndexPushed as verifyIndexPushedShared,
} from '@dsh-workbench/shared/host-internal/supply';
import { workbenchRootOf } from '@dsh-workbench/shared/host-internal/data';

import { MarketIndexError } from './market-index-rules.mjs';

export { MarketIndexError, failureEnvelopeOf, messageOf, shortOf } from './market-index-rules.mjs';
export { tailOf };

const errorOf = (message, code, command) => new MarketIndexError(message, code, command);

function gitOf(exec) {
  return (args, workdir) => runGit(exec, workdir, args, { allowFailure: true });
}

export function runGit(exec, cwd, argv, { allowFailure = false } = {}) {
  return exec('git', ['-C', cwd, ...argv], { capture: true, allowFailure });
}

export function revOf(exec, workdir, ref) {
  const result = runGit(exec, workdir, ['rev-parse', ref], { allowFailure: true });
  return result.status === 0 ? result.stdout.trim() : '';
}

export async function currentBranch(exec, cwd) {
  return await indexCurrentBranch({ git: gitOf(exec), workdir: cwd, errorOf });
}

export async function worktreeOf(plan, exec, home) {
  return await indexWorktreeOf({
    git: gitOf(exec),
    root: workbenchRootOf(home),
    source: plan.source,
    errorOf,
  });
}

export async function assertClean(exec, workdir) {
  await assertIndexClean({ git: gitOf(exec), workdir, errorOf });
}

export async function openIndexWorkspace({ plan, exec, home, resume, resumePaths = [], onBranch }) {
  const opened = await openIndexWorkspaceShared({
    git: gitOf(exec),
    root: workbenchRootOf(home),
    source: plan.source,
    ...(resume === undefined ? {} : { resume }),
    resumePaths,
    ...(onBranch === undefined ? {} : { onBranch }),
    errorOf,
  });
  return { workdir: opened.worktree, dir: opened.dir, branch: opened.branch };
}

export async function syncIndexWorkspace({ exec, workdir, branch, guard }) {
  return await syncIndexWorkspaceShared({
    git: gitOf(exec),
    workdir,
    branch,
    ...(guard === undefined ? {} : { guard }),
    errorOf,
  });
}

export function forgetIndexedVersion(workdir, dir, name, version) {
  forgetIndexedVersionShared(workdir, dir, name, version);
}

export async function remoteHeadOf(exec, workdir, branch) {
  return await remoteHeadOfShared({ git: gitOf(exec), workdir, branch, errorOf });
}

export async function pushIndexCommit({ exec, ...rest }) {
  return await pushIndexCommitShared({ ...rest, git: gitOf(exec), errorOf });
}

export async function verifyIndexPushed({ exec, ...rest }) {
  return await verifyIndexPushedShared({ ...rest, git: gitOf(exec), errorOf });
}
