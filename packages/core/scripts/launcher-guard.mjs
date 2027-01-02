import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { messageOf } from '@dsh-workbench/shared/host-internal/guards';

function attemptOf(run) {
  try {
    return { ok: true, value: run() };
  } catch (error) {
    return { ok: false, reason: messageOf(error) };
  }
}

function manifestOf(path) {
  const read = attemptOf(() => JSON.parse(readFileSync(path, 'utf8')));
  return read.ok ? { ok: true, manifest: read.value } : read;
}

export function floorOf(manifestPath) {
  const read = manifestOf(manifestPath);
  if (!read.ok) return { ok: false, reason: read.reason };
  const engines = read.manifest.engines ?? {};
  return { ok: true, floor: typeof engines.dsh === 'string' ? engines.dsh : '' };
}

export function versionGateOf(floorText, versionText) {
  const floor = /^>=\s*(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec((floorText ?? '').trim());
  const got = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/.exec((versionText ?? '').trim());
  if (floor === null || got === null) return 0;
  const want = { nums: [+floor[1], +floor[2], +floor[3]], pre: floor[4] === undefined ? [] : floor[4].split('.') };
  const have = { nums: [+got[1], +got[2], +got[3]], pre: got[4] === undefined ? [] : got[4].split('.') };
  for (let i = 0; i < 3; i += 1) {
    if (have.nums[i] !== want.nums[i]) return have.nums[i] > want.nums[i] ? 0 : 1;
  }
  if (have.pre.length === 0) return 0;
  if (want.pre.length === 0) return 1;
  for (let i = 0; i < Math.max(have.pre.length, want.pre.length); i += 1) {
    const a = have.pre[i];
    const b = want.pre[i];
    if (a === undefined) return 1;
    if (b === undefined) return 0;
    const an = /^\d+$/.test(a);
    const bn = /^\d+$/.test(b);
    if (an && bn) {
      if (+a !== +b) return +a > +b ? 0 : 1;
      continue;
    }
    if (an !== bn) return an ? 1 : 0;
    if (a !== b) return a > b ? 0 : 1;
  }
  return 0;
}

function parsedOf(raw) {
  return attemptOf(() => JSON.parse(raw ?? ''));
}

function jsonValueOf(raw, key) {
  const parsed = parsedOf(raw);
  if (!parsed.ok) return parsed;
  return { ok: true, value: parsed.value[key] };
}

export function jsonFieldOf(raw, key) {
  const read = jsonValueOf(raw, key);
  return read.ok ? { ok: true, text: String(read.value ?? '') } : read;
}

export function jsonJoinedOf(raw, key) {
  const read = jsonValueOf(raw, key);
  if (!read.ok) return read;
  return { ok: true, text: Array.isArray(read.value) ? read.value.join('、') : String(read.value ?? '') };
}

export function bundlesGateOf(manifestPath, pkg) {
  const read = manifestOf(manifestPath);
  if (!read.ok) return { exitCode: 2, message: `dsh-workbench: 读不了 profile 清单 ${manifestPath}：${read.reason}` };
  const profile = read.manifest.dsh?.profile ?? {};
  const bundles = Array.isArray(profile.bundles) ? profile.bundles : [];
  return { exitCode: bundles.includes(pkg) ? 0 : 1 };
}

export function runCli(argv) {
  const [command, ...rest] = argv;
  if (command === 'floor') {
    const read = floorOf(rest[0]);
    if (!read.ok) {
      console.error(read.reason);
      return 1;
    }
    process.stdout.write(read.floor);
    return 0;
  }
  if (command === 'version-gate') return versionGateOf(rest[0], rest[1]);
  if (command === 'json-field' || command === 'json-join') {
    const read = command === 'json-field' ? jsonFieldOf(rest[0], rest[1]) : jsonJoinedOf(rest[0], rest[1]);
    if (!read.ok) {
      console.error(read.reason);
      return 1;
    }
    process.stdout.write(read.text);
    return 0;
  }
  if (command === 'bundles-gate') {
    const result = bundlesGateOf(rest[0], rest[1]);
    if (result.message !== undefined) console.error(result.message);
    return result.exitCode;
  }
  console.error(`unknown command: ${command ?? ''}`);
  return 2;
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) process.exitCode = runCli(process.argv.slice(2));
