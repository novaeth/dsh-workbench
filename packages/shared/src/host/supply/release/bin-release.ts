import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { BinInstall, BinNeed } from '../../../contract/needs.js';
import type { HostOs } from '../../../contract/protocol/platform.js';
import { archiveKindOf, readArchiveEntry } from '../npm/archive.js';
import { now } from '../../runtime/time.js';

/**
 * 发布资产按 `平台-架构` 一项一项写：发布者怎么命名就怎么写，不靠模板猜。
 */
export type ReleaseInstall = Extract<BinInstall, { kind: 'release' }>;

/**
 * 认得的资产键：`darwin-arm64` / `linux-x64` / `win32-x64` 这一类。
 */
export type ReleaseAssetKey = string;

/**
 * 一个平台要下载的那一份：URL、归档里的命令路径、可选的校验和。
 */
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

/**
 * 解一个平台的结果：要么给得出要下载什么，要么说清为什么给不出。
 */
export type ReleaseTargetResult =
  | { readonly ok: true; readonly target: ReleaseTarget }
  | { readonly ok: false; readonly reason: string };

/**
 * 把架构名归一成资产键里用的那个写法。
 * @param arch `process.arch` 或同类字符串。
 * @returns `x64` / `arm64` / `ia32` 这些；认不出就原样小写。
 */
export function releaseArchOf(arch: string): string {
  const lower = arch.trim().toLowerCase();
  if (lower === 'x64' || lower === 'amd64' || lower === 'x86_64') return 'x64';
  if (lower === 'arm64' || lower === 'aarch64') return 'arm64';
  return lower;
}

/**
 * 这个平台对应的资产键。
 * @param os 宿主平台。
 * @param arch 架构。
 * @returns 例如 `darwin-arm64`；平台认不出就是 `undefined`。
 */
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

/**
 * 查「这个仓最新一版是什么」的地址。
 * @param repo `owner/name`。
 * @returns GitHub 的 latest 接口地址。
 */
export function releaseLatestUrlOf(repo: string): string {
  return `https://api.github.com/repos/${repo.trim()}/releases/latest`;
}

/**
 * 从 GitHub 的 latest 响应里取版本号（去掉前导 `v`）。
 * @param raw 解析后的 JSON。
 * @returns 版本号；形状不对就是 `undefined`。
 */
export function releaseVersionOfJson(raw: unknown): string | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const tag = (raw as Record<string, unknown>)['tag_name'];
  if (typeof tag !== 'string') return undefined;
  const trimmed = tag.trim().replace(/^v/, '');
  return trimmed === '' ? undefined : trimmed;
}

/**
 * 算出这个平台要下载什么。
 * @param need 一条声明了 release 安装的 bin need。
 * @param install 声明里的 release 安装来源。
 * @param options 平台与架构。
 * @returns 目标，或说清缺什么。
 */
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

/**
 * 装二进制时要用的那几个外部动作：下载、落盘、建目录、看文件在不在。
 */
export interface ReleaseInstallIo {
  readonly download: (url: string) => Promise<Uint8Array>;
  readonly write: (path: string, bytes: Uint8Array) => Promise<void>;
  readonly mkdir: (path: string) => Promise<void>;
  readonly exists: (path: string) => boolean;
  readonly record: (path: string, record: ReleaseRecord) => Promise<void>;
}

/**
 * 装失败的原因分类：每一种在界面上该说的话不一样。
 */
export type ReleaseInstallProblem = 'network' | 'asset' | 'checksum' | 'entry' | 'write';

/**
 * 装一个发布产物的结果。
 */
export type ReleaseInstallResult =
  | { readonly ok: true; readonly path: string }
  | { readonly ok: false; readonly problem: ReleaseInstallProblem; readonly reason: string };

/**
 * 命令落盘时的文件名：Windows 上补 `.exe`。
 * @param name 命令名。
 * @param os 宿主平台。
 * @returns 文件名。
 */
export function releaseFileNameOf(name: string, os: HostOs): string {
  const base = name.trim();
  if (os !== 'win32' || base.toLowerCase().endsWith('.exe')) return base;
  return `${base}.exe`;
}

/**
 * 从 `sha256sum` 那种校验和文件里挑出这一份资产的那一行。
 * @param text 校验和文件的全文。
 * @param asset 资产名。
 * @returns 期望的十六进制摘要；没有就是 `undefined`。
 */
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

/**
 * 摘要一段字节。
 * @param bytes 内容。
 * @returns 小写十六进制 sha256。
 */
export function sha256Of(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * 装过的那份命令记在盘上的样子：哪个仓、哪个版本、哪份资产、什么时候装的。
 */
export interface ReleaseRecord {
  readonly name: string;
  readonly repo: string;
  readonly version: string;
  readonly asset: string;
  readonly at: number;
}

/**
 * 记一份「这个命令是我们装的」的账，写在命令旁边的隐藏文件里。
 * @param dir 命令所在目录。
 * @param name 命令名。
 * @returns 账本文件的路径。
 */
export function releaseRecordPathOf(dir: string, name: string): string {
  return join(dir, `.${name}.json`);
}

/**
 * 把盘上读到的东西认成一份账；形状不对就当没有，不拿半个记录糊弄。
 * @param raw 读出来的 JSON。
 * @returns 认得出就是这条记录。
 */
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

/**
 * 下载、校验、解包、落盘，把一个发布产物装成工作台自己的命令。
 * @param options 目标、落点目录、外部动作与平台。
 * @returns 装好后的路径，或说清卡在哪一步。
 */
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
