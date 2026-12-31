import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execaSync } from 'execa';
import semver from 'semver';
import {
  dshHomeOf as dshHomeFrom,
  artifactDir,
  workbenchRootOf as workbenchRootFrom,
} from '@dsh-workbench/shared/host-internal/data';

import { normalizeRegistry as normalizeRegistryAddress } from '@dsh-workbench/shared/host-internal/supply';
import {
  RELEASE_EXIT_RESUMABLE,
  needsUserFieldsOf,
  resumableOutcomeOf,
} from '@dsh-workbench/shared/contract/protocol/release-outcome';
import { tailOfText as tailOf } from '../support/pack-files.mjs';

export class ReleaseError extends Error {
  constructor(message, code = 1) {
    super(message);
    this.name = 'ReleaseError';
    this.code = code;
  }
}

export class ResumableError extends ReleaseError {
  constructor(message, resume) {
    super(message, RELEASE_EXIT_RESUMABLE);
    this.name = 'ResumableError';
    this.resume = resume;
  }

  toJSON() {
    return resumableOutcomeOf(this.message, this.resume);
  }
}

export class NeedsUser extends Error {
  constructor(step, text, command, extra = {}) {
    super(text);
    this.name = 'NeedsUser';
    this.step = step;
    this.text = text;
    this.command = command;
    this.extra = extra;
  }

  toJSON() {
    return needsUserFieldsOf(this.step, this.text, this.command, this.extra);
  }
}

export { tailOf };

export function normalizeRegistry(url) {
  return normalizeRegistryAddress(String(url ?? ''));
}

export function dshHomeOf(home) {
  return dshHomeFrom(home);
}

export function workbenchRootOf(home) {
  const staging = process.env.DSH_WB_RELEASE_HOME?.trim();
  if (staging !== undefined && staging !== '') return staging;
  return workbenchRootFrom(home);
}

export function artifactsDirOf(home, unit) {
  return artifactDir(unit, workbenchRootOf(home));
}

export function publishTagOf(version) {
  const prerelease = semver.prerelease(String(version ?? '').trim());
  if (prerelease === null) return undefined;
  return typeof prerelease[0] === 'string' ? prerelease[0] : 'next';
}

export function defaultExec(command, argv, { cwd, capture = false, allowFailure = false } = {}) {
  const cache = join(tmpdir(), 'dsh-wb-npm-cache');
  const logs = join(tmpdir(), 'dsh-wb-npm-logs');
  mkdirSync(cache, { recursive: true });
  mkdirSync(logs, { recursive: true });
  let result;
  try {
    result = execaSync(command, argv, {
      cwd,
      env: { ...process.env, npm_config_cache: cache, npm_config_logs_dir: logs },
      reject: false,
      stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    });
  } catch (error) {
    if (allowFailure) return { status: 1, stdout: '', stderr: String(error) };
    throw new ReleaseError(`无法运行 ${command}：${String(error)}`);
  }
  const status = result.exitCode ?? 1;
  const stdout = typeof result.stdout === 'string' ? result.stdout : '';
  const stderr = typeof result.stderr === 'string' ? result.stderr : '';
  if (status !== 0 && !allowFailure) {
    const text = tailOf(`${stdout}\n${stderr}`);
    throw new ReleaseError(`${command} ${argv.join(' ')} 失败${text === '' ? '' : `：${text}`}`);
  }
  return { status, stdout, stderr };
}
