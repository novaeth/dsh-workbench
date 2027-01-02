import { readJsonAttempt } from '@dsh-workbench/shared/host-internal/runtime';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import semver from 'semver';
import { outputTailOf } from '@dsh-workbench/shared/host-internal/platform';

import { DESIGN_FILE } from '../contract/design-record.mjs';
import { isWorkbenchModule } from '../support/pack-files.mjs';
import { canRunModuleScripts } from '../support/user-toolchain.mjs';
import { packageManagerOf } from './pm.mjs';
import { scriptFailureText } from './script-failure.mjs';
import { ReleaseError } from './release-util.mjs';

const CLI = fileURLToPath(new URL('../../bin/dsh-wb-module.mjs', import.meta.url));
const SCRIPTS = ['typecheck', 'test', 'selfcheck'];
const OPTIONAL_SCRIPTS = new Set(['typecheck', 'test', 'selfcheck']);

function stage(exec, command, argv, { cwd, capture, err, label }) {
  const result = exec(command, argv, { cwd, capture, allowFailure: true });
  if (result.status === 0) return result;
  if (capture) {
    const text = outputTailOf(`${result.stdout}\n${result.stderr}`, { lines: 30, joiner: '\n', trim: 'text' });
    if (text !== '') err(text);
  }
  throw new ReleaseError(`${label} 失败 —— 请先修复错误，不要发布`);
}

export function runModuleCli(exec, root, argv, options) {
  return stage(exec, process.execPath, [CLI, ...argv, '--cwd', root], {
    ...options,
    label: `dsh-wb-module ${argv.join(' ')}`,
  });
}

function runScriptStage(exec, root, script, options) {
  const pm = packageManagerOf(root);
  const result = exec(pm, ['run', script], { cwd: root, capture: options.capture, allowFailure: true });
  if (result.status === 0) return result;
  if (options.capture) {
    const text = outputTailOf(`${result.stdout}\n${result.stderr}`, { lines: 30, joiner: '\n', trim: 'text' });
    if (text !== '') options.err(text);
  }
  throw new ReleaseError(
    scriptFailureText({
      pm,
      script,
      status: result.status,
      stdout: result.stdout,
      stderr: result.stderr,
      captured: options.capture === true,
      node: { version: process.version, path: process.execPath },
      ...(options.engineProblem === undefined ? {} : { engineProblem: options.engineProblem }),
    }),
  );
}

function engineProblemOf(root) {
  const attempt = readJsonAttempt(join(root, 'package.json'));
  if (!attempt.ok) return undefined;
  const manifest = attempt.value;
  const engines = manifest === null || typeof manifest !== 'object' ? undefined : manifest.engines;
  const range = engines !== null && typeof engines === 'object' ? engines.node : undefined;
  if (typeof range !== 'string' || range.trim() === '') return undefined;
  return semver.satisfies(process.version, range)
    ? undefined
    : `仓库要求 node ${range}，这次用的是 ${process.version}（工作台自带）`;
}

function runGate(exec, root, options) {
  const engineProblem = engineProblemOf(root);
  runModuleCli(exec, root, ['build', '--no-push'], options);
  const skipped = [];
  const tools = canRunModuleScripts();
  for (const script of SCRIPTS) {
    if (!tools && OPTIONAL_SCRIPTS.has(script)) {
      skipped.push(script);
      continue;
    }
    runScriptStage(exec, root, script, { ...options, engineProblem });
  }
  return skipped;
}

function runChecks(exec, root, options) {
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const name = typeof manifest.name === 'string' ? manifest.name : '';
  const isModule = isWorkbenchModule(manifest);
  runModuleCli(exec, root, isModule && name !== '' ? ['check', '--package', name] : ['check'], options);
  if (existsSync(join(root, DESIGN_FILE))) runModuleCli(exec, root, ['design', 'check'], options);
}

export { runGate, runChecks };
