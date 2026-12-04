import { existsSync, lstatSync, readFileSync, readlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const home = process.argv[2];
const version = process.argv[3];
const profile = process.argv[4] ?? 'desktop';
if (home === undefined || version === undefined) {
  process.stderr.write('用法：assert-pointer.mjs <DSH_HOME> <version> [profile]\n');
  process.exit(2);
}
const profileDir = join(home, 'profiles', profile);
const core = '@dsh-workbench/core';
const spec = 'link:.dsh-workbench/current/node_modules/@dsh-workbench/core';
const fail = (message) => {
  process.stderr.write(`assert-pointer: ${message}\n`);
  process.exit(1);
};
const manifest = JSON.parse(readFileSync(join(profileDir, 'package.json'), 'utf8'));
if ((manifest.dependencies ?? {})[core] !== spec) {
  fail(`清单里的 ${core} 不是稳定指针：${String((manifest.dependencies ?? {})[core])}`);
}
const pointer = join(profileDir, '.dsh-workbench', 'current');
if (!existsSync(pointer) || !lstatSync(pointer).isSymbolicLink()) fail('current 不是链接');
const target = resolve(dirname(pointer), readlinkSync(pointer));
const wanted = resolve(join(home, 'workbench', 'versions', version));
if (target !== wanted) fail(`current 指向 ${target}，不是 ${wanted}`);
const lockPath = join(profileDir, 'pnpm-lock.yaml');
if (existsSync(lockPath)) {
  const lock = readFileSync(lockPath, 'utf8');
  if (!lock.includes(spec)) fail('锁里没有稳定指针 spec');
  const versioned = lock
    .split('\n')
    .filter((line) => line.includes('@dsh-workbench/') && line.includes('/versions/'));
  if (versioned.length > 0) fail(`锁里还有按版本写的路径：${versioned[0]?.trim() ?? ''}`);
}
process.stdout.write(`pointer ok：${profile} -> ${version}\n`);
