import { execaSync } from 'execa';

const REQUIRED = ['node', 'pnpm'];

function answers(bin) {
  const result = execaSync(bin, ['--version'], { stdio: 'pipe', timeout: 15_000, reject: false });
  return result.exitCode === 0;
}

export function canRunModuleScripts() {
  return REQUIRED.every((bin) => answers(bin));
}

export function userToolchainHint() {
  return '这台机器上没有整套的 node / pnpm（内置运行时跑不了测试要用的原生绑定）';
}
