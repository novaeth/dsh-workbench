import { join } from 'node:path';
import { execa } from 'execa';
import { workbenchRoot } from '@dsh-workbench/shared/host-internal/data';
import { compareVersions, removePath } from '@dsh-workbench/shared/host-internal/runtime';
import {
  SELF_UPDATE_PACKAGES,
  generationAlignedProblems,
  generationPointerTarget,
  rosterOf,
  reconcileWorkbenchLinks,
} from '@dsh-workbench/shared/host-internal/supply';
import { versionProjectFiles, versionSelfCheck, writeVersionProject } from '@dsh-workbench/adapters-default';

const CORE = '@dsh-workbench/core';

export async function defaultRunPnpm(versionDir) {
  const result = await execa('pnpm', ['install', '--dir', versionDir], {
    cwd: versionDir,
    env: process.env,
    stdio: ['inherit', 'pipe', 'pipe'],
    reject: false,
  });
  if (result.stdout !== '') process.stderr.write(result.stdout);
  if (result.stderr !== '') process.stderr.write(result.stderr);
  if (result.exitCode !== 0) throw new Error(`pnpm 退出码 ${String(result.exitCode)}`);
}

export function versionOfProfile(profileDir, asked) {
  if (asked !== undefined && asked !== '') return asked;
  return rosterOf(profileDir).packageOf(CORE).profilePackage?.version;
}

export async function installGeneration(input) {
  const writeOut = input.writeOut ?? (() => {});
  const runPnpm = input.runPnpm ?? defaultRunPnpm;
  const root = input.workbenchHome ?? workbenchRoot();
  const version = versionOfProfile(input.profileDir, input.version);
  if (version === undefined) return { ok: false, code: 1, message: '读不到要装的工作台版本' };
  const installed = rosterOf(input.profileDir).packageOf(CORE).profilePackage?.version;
  if (installed !== undefined && compareVersions(version, installed) === -1 && input.allowDowngrade !== true) {
    return {
      ok: false,
      code: 3,
      message: `拒绝降级：profile 里是 ${installed}，要装的是 ${version}。确实要降级请加 --allow-downgrade`,
    };
  }
  const project = versionProjectFiles({
    profileDir: input.profileDir,
    versionsDir: join(root, 'versions'),
    version,
    packages: SELF_UPDATE_PACKAGES,
  });
  const coreDir = join(project.dir, 'node_modules', CORE);
  if (versionSelfCheck({ versionDir: project.dir, version, packages: SELF_UPDATE_PACKAGES })) {
    writeOut(coreDir);
    return { ok: true, code: 0, coreDir };
  }
  writeVersionProject(project);
  try {
    await runPnpm(project.dir);
    if (!versionSelfCheck({ versionDir: project.dir, version, packages: SELF_UPDATE_PACKAGES })) {
      removePath(join(project.dir, 'node_modules'));
      await runPnpm(project.dir);
    }
  } catch (error) {
    return { ok: false, code: 1, message: `版本目录没装成：${messageOf(error)}` };
  }
  if (!versionSelfCheck({ versionDir: project.dir, version, packages: SELF_UPDATE_PACKAGES })) {
    return { ok: false, code: 1, message: `版本目录仍然不全：${project.dir}` };
  }
  writeOut(coreDir);
  return { ok: true, code: 0, coreDir };
}

export function adoptGeneration(input) {
  const writeOut = input.writeOut ?? (() => {});
  const root = input.workbenchHome ?? workbenchRoot();
  const version = versionOfProfile(input.profileDir, input.version);
  if (version === undefined) return { ok: false, code: 1, message: '读不到要迁到哪一代' };
  const versionDir = join(root, 'versions', version);
  if (!versionSelfCheck({ versionDir, version, packages: SELF_UPDATE_PACKAGES })) {
    return { ok: false, code: 1, message: `版本目录不全，不把 profile 指过去：${versionDir}` };
  }
  const result = reconcileWorkbenchLinks({ profileDir: input.profileDir, versionDir });
  if (result.unsupported.length > 0) {
    return { ok: false, code: 1, message: `这几条现在接管不了（不是托管链接或版本目录里没有），先留到下次升级再迁：${result.unsupported.join('、')}` };
  }
  const pointer = generationPointerTarget(input.profileDir);
  if (pointer === undefined) return { ok: false, code: 1, message: '清单与链接改了，但指针没建起来' };
  const problems = generationAlignedProblems({ profileDir: input.profileDir, versionDir });
  if (problems.length > 0) return { ok: false, code: 1, message: `对齐没完成：${problems.join('；')}` };
  writeOut(pointer);
  return { ok: true, code: 0, pointer };
}

function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}
