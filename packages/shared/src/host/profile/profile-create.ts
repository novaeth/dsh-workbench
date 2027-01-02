import { messageOf, text } from '../../contract/guards.js';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { workbenchRootOf } from '../data/data-root.js';
import { hostInside } from '../runtime/fs/inside.js';
import type { PostResource, RouteHandler } from '../runtime/http.js';
import { quoteShellArgFor, shellKindOf } from '../platform/ops/shell-text.js';
import type {
  ProfileCreateApplyReply,
  ProfileCreateProfile,
  ProfileCreateRouteReply,
  ProfileCreateSnapshot,
} from '../../contract/protocol/profile-create.js';
import { PROFILE_CREATE_RESOURCE } from '../../contract/protocol/profile-create.js';
import { profileManifestOf, profileNamesOf } from './profile-inventory.js';
import type { Seam } from '../seam/run.js';

export const PROFILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const BUNDLE = '@dsh-workbench/core';
const SETUP_TIMEOUT_MS = 10 * 60 * 1000;

export type ProfileSetupRunner = (
  env: Readonly<Record<string, string>>,
) => Promise<{ ok: boolean; log: string }>;

export function profileNameProblemOf(name: string, source: string, taken: readonly string[]): string | undefined {
  const trimmed = name.trim();
  if (trimmed === '') return '名字不能为空';
  if (!PROFILE_NAME.test(trimmed)) return '只用字母、数字、点、下划线或短横线，且以字母或数字开头';
  if (trimmed === source) return '来源不能是新工作台自己';
  if (taken.includes(trimmed)) return `已经有 profile：${trimmed}`;
  return undefined;
}

export function profileSourceProblemOf(source: string, name: string, profiles: readonly string[]): string | undefined {
  if (source === '') return '先选一个来源 profile';
  if (source === name) return '来源不能是新工作台自己';
  if (!profiles.includes(source)) return `没有这个 profile：${source}`;
  return undefined;
}

export function profileSetupEnvOf(input: {
  readonly home: string;
  readonly profile: string;
  readonly source: string;
  readonly copySettings: boolean;
}): Record<string, string> {
  return {
    DSH_HOME: input.home,
    DSH_WORKBENCH_HOME: workbenchRootOf(input.home, { WORKBENCH_PROFILE: input.profile }),
    WORKBENCH_PROFILE: input.profile,
    WORKBENCH_SOURCE_PROFILE: input.source,
    WB_CLONE: '1',
    WB_COPY_SETTINGS: input.copySettings ? '1' : '0',
  };
}

export function profileSetupRunnerOf(seam: Seam | undefined, packageRoot: string): ProfileSetupRunner {
  return async (env) => {
    if (seam === undefined) return { ok: false, log: '这台机器上没有 shell 服务，建不了新的工作台。' };
    const bin = join(packageRoot, 'bin', 'dsh-workbench');
    try {
      const outcome = await seam.run({
        argv: ['bash', bin, 'setup'],
        intent: { kind: 'product' },
        env,
        timeoutMs: SETUP_TIMEOUT_MS,
      });
      const log = [outcome.stdout, outcome.stderr].filter((part) => part.trim() !== '').join('\n');
      return { ok: outcome.exitCode === 0 && !outcome.timedOut && !outcome.aborted, log };
    } catch (error) {
      return { ok: false, log: messageOf(error) };
    }
  };
}

export interface ProfileCreateDeps {
  readonly home: string;
  readonly self: string;
  readonly packageRoot: string;
  readonly platform?: NodeJS.Platform | undefined;
  readonly runSetup?: ((env: Readonly<Record<string, string>>) => Promise<{ ok: boolean; log: string }>) | undefined;
}

export function profileCreateSnapshot(deps: ProfileCreateDeps): ProfileCreateSnapshot {
  const profiles: ProfileCreateProfile[] = profileNamesOf(join(deps.home, 'profiles')).map((name) => ({
    name,
    current: name === deps.self,
    readable: true,
  }));
  return { current: deps.self, profiles };
}

export function profileCreateHandler(deps: ProfileCreateDeps): RouteHandler<ProfileCreateRouteReply> {
  return () => ({ ok: true, ...profileCreateSnapshot(deps) });
}

function startCommandOf(deps: ProfileCreateDeps, profile: string): string | undefined {
  if (shellKindOf(deps.platform) === 'pwsh') return undefined;
  const bin = join(deps.packageRoot, 'bin', 'dsh-workbench');
  return `${quoteShellArgFor(bin, deps.platform)} --profile ${quoteShellArgFor(profile, deps.platform)}`;
}

export async function profileCreateApply(
  deps: ProfileCreateDeps,
  payload: unknown,
): Promise<ProfileCreateApplyReply> {
  const body = typeof payload === 'object' && payload !== null ? (payload as Record<string, unknown>) : {};
  const profile = text(body['profile']).trim();
  const source = text(body['source']).trim();
  const copy = typeof body['copy'] === 'object' && body['copy'] !== null ? (body['copy'] as Record<string, unknown>) : {};
  const flags = {
    settings: copy['settings'] === true,
  };
  const profilesDir = join(deps.home, 'profiles');
  const known = profileNamesOf(profilesDir);
  const nameProblem = profileNameProblemOf(profile, source, known);
  if (nameProblem !== undefined) return { ok: false, text: nameProblem };
  const sourceProblem = profileSourceProblemOf(source, profile, known);
  if (sourceProblem !== undefined) return { ok: false, text: sourceProblem };
  if (existsSync(join(profilesDir, profile))) return { ok: false, text: `已经有 profile：${profile}` };
  const targetHome = join(deps.home, profile);
  if (existsSync(targetHome)) return { ok: false, text: `运行时目录已经存在：${targetHome}` };
  const env = profileSetupEnvOf({ home: deps.home, profile, source, copySettings: flags.settings });
  const setup = deps.runSetup;
  if (setup === undefined) {
    return { ok: false, text: '这台机器上没有装工作台的脚本入口，建不了新的工作台。' };
  }
  const cleanup = (): void => {
    try {
      if (hostInside(profilesDir, join(profilesDir, profile), { equal: false })) rmSync(join(profilesDir, profile), { recursive: true, force: true });
      if (hostInside(deps.home, targetHome, { equal: false })) rmSync(targetHome, { recursive: true, force: true });
    } catch {
      return;
    }
  };
  const result = await setup(env);
  if (!result.ok) {
    cleanup();
    return { ok: false, text: `创建失败：${result.log.trim().slice(-1200) || 'setup 没给出原因'}` };
  }
  const manifest = profileManifestOf(join(profilesDir, profile));
  if (!manifest.ok) {
    cleanup();
    return { ok: false, text: `工作台配置已创建，但无法读取清单：${manifest.problem}` };
  }
  if (!manifest.manifest.bundles.includes(BUNDLE)) {
    cleanup();
    return { ok: false, text: 'profile 建好了，但工作台 bundle 没被选中；先运行一次 setup 修好它' };
  }
  const copied = Object.entries(flags)
    .filter(([, on]) => on)
    .map(([name]) => name);
  const command = startCommandOf(deps, profile);
  return {
    ok: true,
    profile,
    source,
    home: targetHome,
    ...(command === undefined ? {} : { command }),
    copied,
  };
}

export function profileCreateAction(deps: ProfileCreateDeps): PostResource<ProfileCreateApplyReply> {
  return {
    resource: PROFILE_CREATE_RESOURCE,
    handle: (payload: unknown) => profileCreateApply(deps, payload),
  };
}
