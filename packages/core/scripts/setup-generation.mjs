import { join, relative } from 'node:path';
import { execa } from 'execa';
import {
  compareVersions,
  generationPointerTarget,
  readProfilePackage,
  reconcileWorkbenchLinks,
  removePath,
  workbenchRoot,
} from '@dsh-workbench/shared/host';
import { versionProjectFiles, versionSelfCheck, writeVersionProject } from '@dsh-workbench/adapters-default';

const CORE = '@dsh-workbench/core';

function argOf(name, fallback) {
  const index = process.argv.indexOf(name);
  return index === -1 ? fallback : process.argv[index + 1];
}

function fail(message, code = 1) {
  process.stderr.write(`dsh-workbench: ${message}\n`);
  process.exitCode = code;
}

function profileDirOf() {
  const value = argOf('--profile-dir');
  if (value === undefined || value === '') {
    fail('缺少 --profile-dir');
    return undefined;
  }
  return value;
}

function versionOf(profileDir) {
  const asked = argOf('--version');
  if (asked !== undefined && asked !== '') return asked;
  return readProfilePackage(profileDir, CORE)?.version;
}

async function installPnpm(versionDir) {
  const result = await execa('pnpm', ['install', '--dir', versionDir], {
    cwd: versionDir,
    env: process.env,
    stdio: ['inherit', 'pipe', 'pipe'],
    shell: true,
    reject: false,
  });
  if (result.stdout !== '') process.stderr.write(result.stdout);
  if (result.stderr !== '') process.stderr.write(result.stderr);
  if (result.exitCode !== 0) throw new Error(`pnpm 退出码 ${String(result.exitCode)}`);
}

async function install() {
  const profileDir = profileDirOf();
  if (profileDir === undefined) return;
  const version = versionOf(profileDir);
  if (version === undefined) {
    fail('问不到要装的工作台版本');
    return;
  }
  const installed = readProfilePackage(profileDir, CORE)?.version;
  if (
    installed !== undefined &&
    compareVersions(version, installed) === -1 &&
    !process.argv.includes('--allow-downgrade')
  ) {
    fail(`拒绝降级：profile 里是 ${installed}，要装的是 ${version}。确实要降级请加 --allow-downgrade`, 3);
    return;
  }
  const project = versionProjectFiles({ profileDir, versionsDir: join(workbenchRoot(), 'versions'), version });
  writeVersionProject(project);
  try {
    await installPnpm(project.dir);
    if (!versionSelfCheck({ versionDir: project.dir, version })) {
      process.stderr.write('dsh-workbench: 装完自检没过，清掉 node_modules 重装一遍\n');
      removePath(join(project.dir, 'node_modules'));
      await installPnpm(project.dir);
    }
  } catch (error) {
    fail(`版本目录没装成：${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  if (!versionSelfCheck({ versionDir: project.dir, version })) {
    fail(`版本目录仍然不全：${project.dir}`);
    return;
  }
  process.stdout.write(`${join(project.dir, 'node_modules', CORE)}\n`);
}

function adopt() {
  const profileDir = profileDirOf();
  if (profileDir === undefined) return;
  const version = versionOf(profileDir);
  if (version === undefined) {
    fail('问不到要迁到哪一代');
    return;
  }
  const versionDir = join(workbenchRoot(), 'versions', version);
  const result = reconcileWorkbenchLinks({ profileDir, versionDir });
  if (result.unsupported.length > 0) {
    process.stderr.write(
      `dsh-workbench: 这几条还是真目录，先留到下次升级再迁：${result.unsupported.join('、')}\n`,
    );
    return;
  }
  const pointer = generationPointerTarget(profileDir);
  if (pointer === undefined) {
    fail('清单与链接改了，但指针没建起来');
    return;
  }
  process.stdout.write(`工作台已指向 ${relative(profileDir, pointer)}\n`);
}

if (process.argv[2] === 'install') await install();
else if (process.argv[2] === 'adopt') adopt();
else fail('用法：setup-generation.mjs install|adopt --profile-dir <dir> [--version <v>] [--allow-downgrade]');
