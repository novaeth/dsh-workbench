import { versionsDir as versionsDirOf, workbenchRoot, workbenchSelfUpdateMarker } from '@dsh-workbench/shared/host-internal/data';
import { bootFileIn, upFileIn } from '@dsh-workbench/shared/host-internal/runtime';
import type {
  SelfUpdatePaths,
  SelfUpdateRequest,
  SelfUpdateStart,
} from '@dsh-workbench/shared/host-internal/adapters';
import type { SelfUpdateMarker } from '@dsh-workbench/shared/host-internal/supply';
import { join } from 'node:path';
import { type SelfUpdateCli, cliCommand, isPathDsh } from './self-update-cli.js';

const PATH_DSH: SelfUpdateCli = { file: 'dsh', args: [], env: {} };

export { CORE_ARTIFACTS, SELF_UPDATE_PACKAGES } from '@dsh-workbench/shared/host-internal/supply';

export type { SelfUpdateMarker, SelfUpdatePaths, SelfUpdateRequest, SelfUpdateStart };

export function selfUpdatePaths(): SelfUpdatePaths {
  const dir = workbenchRoot();
  return {
    dir,
    planFile: join(dir, 'self-update-plan.json'),
    marker: workbenchSelfUpdateMarker(),
    log: join(dir, 'self-update.log'),
    versionsDir: versionsDirOf(dir),
  };
}

export function selfUpdateBootFile(dir: string = workbenchRoot()): string {
  return bootFileIn(dir);
}

export function selfUpdateUpFile(dir: string = workbenchRoot()): string {
  return upFileIn(dir);
}

export function recoveryCommand(input: {
  readonly profile: string;
  readonly pkg: string;
  readonly version: string;
  readonly cli?: SelfUpdateCli | undefined;
}): string {
  const cli = input.cli ?? PATH_DSH;
  const command = isPathDsh(cli) ? 'dsh' : cliCommand(cli);
  return `${command} plugin --profile ${input.profile} add ${input.pkg}@${input.version}`;
}

export function selfUpdateRequestProblem(request: SelfUpdateRequest): string | undefined {
  const from = request.from.trim();
  const to = request.to.trim();
  if (from === '') {
    return '读不到当前安装的工作台版本 —— 先在市场里点一次「重新检查」，再试更新。';
  }
  if (request.running !== undefined && request.running !== from) {
    const same = to === '' || to === from;
    if (same) return '这个版本已经安装，请先重启工作台再更新。';
  }
  return undefined;
}
