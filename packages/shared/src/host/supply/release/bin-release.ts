import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { BinInstall, BinNeed } from '../../../contract/needs.js';
import type { HostOs } from '../../../contract/protocol/platform.js';
import { archiveKindOf, readArchiveEntry } from '../npm/archive.js';
import { now } from '../../runtime/time.js';


export type ReleaseInstall = Extract<BinInstall, { kind: 'release' }>;


export type ReleaseAssetKey = string;


export interface ReleaseTarget {
  readonly name: string;
  readonly repo: string;
  readonly version: string;
  readonly tag: string;
  readonly asset: string;
  readonly url: string;
  readonly bin: string;
  readonly checksumAsset?: string | undefined;
  readonly checksumUrl?: string | undefined;
}


export type ReleaseTargetResult =
  | { readonly ok: true; readonly target: ReleaseTarget }
  | { readonly ok: false; readonly reason: string };


export function releaseArchOf(arch: string): string {
  const lower = arch.trim().toLowerCase();
  if (lower === 'x64' || lower === 'amd64' || lower === 'x86_64') return 'x64';
  if (lower === 'arm64' || lower === 'aarch64') return 'arm64';
  return lower;
}


export function releaseAssetKeyOf(os: HostOs, arch: string): ReleaseAssetKey | undefined {
  if (os === 'other') return undefined;
  return `${os}-${releaseArchOf(arch)}`;
}

function withVersion(template: string, version: string): string {
  return template.split('${version}').join(version);
}

function tagOf(version: string): string {
  return version.startsWith('v') ? version : `v${version}`;
}

function releaseBaseOf(repo: string, tag: string, base?: string | undefined): string {
  const root = base?.trim().replace(/\/+$/, '');
  if (root !== undefined && root !== '') return `${root}/releases/download/${tag}`;
  return `https://github.com/${repo}/releases/download/${tag}`;
}


export function releaseLatestUrlOf(repo: string): string {
  return `https://api.github.com/repos/${repo.trim()}/releases/latest`;
}


export function releaseVersionOfJson(raw: unknown): string | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const tag = (raw as Record<string, unknown>)['tag_name'];
  if (typeof tag !== 'string') return undefined;
  const trimmed = tag.trim().replace(/^v/, '');
  return trimmed === '' ? undefined : trimmed;
}


export function releaseTargetOf(
  need: BinNeed,
  install: ReleaseInstall,
  options: { readonly os: HostOs; readonly arch: string; readonly version?: string | undefined },
): ReleaseTargetResult {
  if (install.platforms !== undefined && !install.platforms.includes(options.os)) {
    return { ok: false, reason: `这个模块没给 ${options.os} 准备发布资产` };
  }
  const key = releaseAssetKeyOf(options.os, options.arch);
  if (key === undefined) return { ok: false, reason: '认不出这台机器的平台，没法挑发布资产' };
  const template = install.assets[key];
  if (template === undefined || template.trim() === '') {
    const known = Object.keys(install.assets).sort().join(' / ');
    return { ok: false, reason: `${install.repo} 没有声明 ${key} 的资产（写了：${known}）` };
  }
  const version = (options.version ?? install.version).trim();
  const tag = tagOf(version);
  const asset = withVersion(template, version);
  const base = releaseBaseOf(install.repo.trim(), tag, install.base);
  const checksumAsset = install.sha256 === undefined ? undefined : withVersion(install.sha256, version);
  return {
    ok: true,
    target: {
      name: need.name,
      repo: install.repo.trim(),
      version,
      tag,
      asset,
      url: `${base}/${asset}`,
      bin: install.bin.trim(),
      ...(checksumAsset === undefined ? {} : { checksumAsset }),
      ...(checksumAsset === undefined ? {} : { checksumUrl: `${base}/${checksumAsset}` }),
    },
  };
}


export interface ReleaseInstallIo {
  readonly download: (url: string) => Promise<Uint8Array>;
  readonly write: (path: string, bytes: Uint8Array) => Promise<void>;
  readonly mkdir: (path: string) => Promise<void>;
  readonly exists: (path: string) => boolean;
  readonly record: (path: string, record: ReleaseRecord) => Promise<void>;
}


export type ReleaseInstallProblem = 'network' | 'asset' | 'checksum' | 'entry' | 'write';


export type ReleaseInstallResult =
  | { readonly ok: true; readonly path: string }
  | { readonly ok: false; readonly problem: ReleaseInstallProblem; readonly reason: string };


export function releaseFileNameOf(name: string, os: HostOs): string {
  const base = name.trim();
  if (os !== 'win32' || base.toLowerCase().endsWith('.exe')) return base;
  return `${base}.exe`;
}


export function checksumOfAsset(text: string, asset: string): string | undefined {
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === '') continue;
    const match = /^([0-9a-fA-F]{64})\s+\*?(.+)$/.exec(trimmed);
    if (match === null) continue;
    const name = (match[2] ?? '').trim().split('/').pop() ?? '';
    if (name === asset) return (match[1] ?? '').toLowerCase();
  }
  return undefined;
}


export function sha256Of(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}


export interface ReleaseRecord {
  readonly name: string;
  readonly repo: string;
  readonly version: string;
  readonly asset: string;
  readonly at: number;
}


export function releaseRecordPathOf(dir: string, name: string): string {
  return join(dir, `.${name}.json`);
}


export function releaseRecordOf(raw: unknown): ReleaseRecord | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const record = raw as Record<string, unknown>;
  const name = record['name'];
  const repo = record['repo'];
  const version = record['version'];
  const asset = record['asset'];
  const at = record['at'];
  if (typeof name !== 'string' || name.trim() === '') return undefined;
  if (typeof repo !== 'string' || typeof version !== 'string' || version.trim() === '') return undefined;
  if (typeof asset !== 'string' || typeof at !== 'number') return undefined;
  return { name, repo, version, asset, at };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}


export async function installReleaseBin(options: {
  readonly target: ReleaseTarget;
  readonly dir: string;
  readonly os: HostOs;
  readonly io: ReleaseInstallIo;
}): Promise<ReleaseInstallResult> {
  const { target, dir, os, io } = options;
  const kind = archiveKindOf(target.asset);
  if (kind === undefined) {
    return { ok: false, problem: 'asset', reason: `认不出 ${target.asset} 是什么归档（只认 .zip / .tar.gz）` };
  }
  let bytes: Uint8Array;
  try {
    bytes = await io.download(target.url);
  } catch (error) {
    return { ok: false, problem: 'network', reason: `下载 ${target.asset} 失败：${messageOf(error)}` };
  }
  if (target.checksumUrl !== undefined && target.checksumAsset !== undefined) {
    let text: string;
    try {
      text = new TextDecoder().decode(await io.download(target.checksumUrl));
    } catch (error) {
      return { ok: false, problem: 'network', reason: `下载 ${target.checksumAsset} 失败：${messageOf(error)}` };
    }
    const expected = checksumOfAsset(text, target.asset);
    if (expected === undefined) {
      return { ok: false, problem: 'asset', reason: `${target.checksumAsset} 里没有 ${target.asset} 的摘要` };
    }
    const actual = sha256Of(bytes);
    if (actual !== expected) {
      return {
        ok: false,
        problem: 'checksum',
        reason: `${target.asset} 的摘要对不上（期望 ${expected}，实际 ${actual}）`,
      };
    }
  }
  const wanted = os === 'win32' ? [target.bin, `${target.bin}.exe`] : [target.bin];
  let content: Uint8Array | undefined;
  for (const entry of wanted) {
    try {
      content = await readArchiveEntry({ bytes, entry, kind });
    } catch (error) {
      return { ok: false, problem: 'entry', reason: `解不开 ${target.asset}：${messageOf(error)}` };
    }
    if (content !== undefined) break;
  }
  if (content === undefined) {
    return { ok: false, problem: 'entry', reason: `${target.asset} 里没有 ${wanted.join(' / ')}` };
  }
  const path = join(dir, releaseFileNameOf(target.name, os));
  try {
    await io.mkdir(dir);
    await io.write(path, content);
    await io.record(releaseRecordPathOf(dir, target.name), {
      name: target.name,
      repo: target.repo,
      version: target.version,
      asset: target.asset,
      at: now(),
    });
  } catch (error) {
    return { ok: false, problem: 'write', reason: `写不进 ${path}：${messageOf(error)}` };
  }
  if (!io.exists(path)) {
    return { ok: false, problem: 'write', reason: `写完却读不到 ${path}` };
  }
  return { ok: true, path };
}
