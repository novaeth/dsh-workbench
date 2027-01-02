import { readJsonAttempt } from '@dsh-workbench/shared/host-internal/runtime';
import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  artifactDigestsOf as artifactDigestsFor,
  sourceDigestOf as sourceDigestFor,
} from '@dsh-workbench/shared/host-internal/plugin';

export const STAMP_FILE = 'dist/build-stamp.json';

const STAMP_VERSION = 1;

export function sourceDigestOf(root) {
  return sourceDigestFor(root, 'dist');
}

export function artifactDigestsOf(root) {
  return artifactDigestsFor(root, 'dist');
}

export function writeStamp(root) {
  const file = join(root, STAMP_FILE);
  mkdirSync(dirname(file), { recursive: true });
  const stamp = { version: STAMP_VERSION, source: sourceDigestOf(root), artifacts: artifactDigestsOf(root) };
  writeFileSync(file, `${JSON.stringify(stamp, null, 2)}\n`);
  return stamp;
}

export function stampProblemOf(root, onBroken) {
  const host = join(root, 'dist/host.js');
  const file = join(root, STAMP_FILE);
  if (!existsSync(file)) {
    return existsSync(host)
      ? { kind: 'missing', message: 'dist 里没有构建戳（这份产物不是 dsh-wb-module build 出的）' }
      : undefined;
  }
  const attempt = readJsonAttempt(file);
  if (!attempt.ok) {
    onBroken?.(`构建戳读不出来（${messageOf(attempt.error)}）：这次按没有构建戳处理`);
    return undefined;
  }
  const stamp = attempt.value;
  if (stamp?.version !== STAMP_VERSION || typeof stamp?.source !== 'string') {
    return { kind: 'missing', message: '构建戳的版本对不上，这次产物来自别的工具链版本' };
  }
  if (stamp.source !== sourceDigestOf(root)) {
    return {
      kind: 'stale',
      message: 'dist 是旧产物：构建之后 src/ 或 package.json 又改过，判据看到的行为不是现在源码的行为',
    };
  }
  const artifacts = artifactDigestsOf(root);
  const recorded = typeof stamp.artifacts === 'object' && stamp.artifacts !== null ? stamp.artifacts : {};
  for (const [rel, hash] of Object.entries(recorded)) {
    if (artifacts[rel] === undefined) {
      return { kind: 'tampered', message: `构建之后 ${rel} 被删了` };
    }
    if (artifacts[rel] !== hash) {
      return { kind: 'tampered', message: `构建之后 ${rel} 被改过（产物与构建戳对不上）` };
    }
  }
  return undefined;
}
