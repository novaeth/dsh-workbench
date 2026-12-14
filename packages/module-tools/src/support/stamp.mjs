import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

export const STAMP_FILE = 'dist/build-stamp.json';

const STAMP_VERSION = 1;

const ARTIFACTS = ['dist/host.js', 'client.js'];

function digestOf(content) {
  return createHash('sha256').update(content).digest('hex');
}

function walk(dir, found) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules') continue;
      walk(full, found);
    } else if (entry.isFile()) {
      found.push(full);
    }
  }
}

function sourceFilesOf(root) {
  const files = [];
  const src = join(root, 'src');
  if (existsSync(src)) walk(src, files);
  const manifest = join(root, 'package.json');
  if (existsSync(manifest)) files.push(manifest);
  return files.sort();
}

export function sourceDigestOf(root) {
  const rows = sourceFilesOf(root).map((file) => `${relative(root, file)}:${digestOf(readFileSync(file))}`);
  return digestOf(rows.join('\n'));
}

export function artifactDigestsOf(root) {
  const digests = {};
  for (const rel of ARTIFACTS) {
    const full = join(root, rel);
    if (existsSync(full)) digests[rel] = digestOf(readFileSync(full));
  }
  return digests;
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
  let stamp;
  try {
    stamp = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    onBroken?.(`构建戳读不出来（${error instanceof Error ? error.message : String(error)}）：这次按没有构建戳处理`);
    return undefined;
  }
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
