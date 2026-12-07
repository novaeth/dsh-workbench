import { relative } from 'node:path';
import { adoptGeneration, installGeneration } from './setup-generation-lib.mjs';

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

async function install() {
  const profileDir = profileDirOf();
  if (profileDir === undefined) return;
  const result = await installGeneration({
    profileDir,
    version: argOf('--version'),
    allowDowngrade: process.argv.includes('--allow-downgrade'),
    writeOut: (line) => process.stdout.write(`${line}\n`),
  });
  if (!result.ok) fail(result.message, result.code);
}

function adopt() {
  const profileDir = profileDirOf();
  if (profileDir === undefined) return;
  const result = adoptGeneration({
    profileDir,
    version: argOf('--version'),
    writeOut: (pointer) => process.stdout.write(`工作台已指向 ${relative(profileDir, pointer)}\n`),
  });
  if (!result.ok) fail(result.message, result.code);
}

if (process.argv[2] === 'install') await install();
else if (process.argv[2] === 'adopt') adopt();
else fail('用法：setup-generation.mjs install|adopt --profile-dir <dir> [--version <v>] [--allow-downgrade]');
