import { execaSync } from 'execa';

function answers(bin) {
  try {
    execaSync(bin, ['--version'], { stdio: 'pipe', timeout: 15_000 });
    return true;
  } catch {
    return false;
  }
}

export function userNodeAvailable() {
  return answers('node');
}

export function pnpmRunnerOf() {
  if (answers('pnpm')) return { file: 'pnpm', args: [] };
  const cjs = process.env.DSH_WB_PNPM_CJS?.trim() ?? '';
  return cjs === '' ? undefined : { file: 'node', args: [cjs] };
}

export function canRunModuleScripts() {
  return userNodeAvailable() && pnpmRunnerOf() !== undefined;
}

export function userToolchainHint() {
  return '这台机器上没有单独安装 node（内置运行时跑不了测试要用的原生绑定）';
}
