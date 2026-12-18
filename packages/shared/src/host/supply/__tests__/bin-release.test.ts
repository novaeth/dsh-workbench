import { join } from 'node:path';
import AdmZip from 'adm-zip';
import { describe, expect, it } from 'vitest';
import { binNeedOf } from '../../../testing/needs.js';
import type { BinInstall } from '../../../contract/needs.js';
import {
  checksumOfAsset,
  installReleaseBin,
  releaseArchOf,
  releaseAssetKeyOf,
  releaseTargetOf,
  sha256Of,
  type ReleaseInstallIo,
} from '../release/bin-release.js';

const GH: Extract<BinInstall, { kind: 'release' }> = {
  kind: 'release',
  repo: 'cli/cli',
  version: '2.106.0',
  assets: {
    'darwin-arm64': 'gh_${version}_macOS_arm64.zip',
    'darwin-x64': 'gh_${version}_macOS_amd64.zip',
    'linux-x64': 'gh_${version}_linux_amd64.tar.gz',
    'win32-x64': 'gh_${version}_windows_amd64.zip',
  },
  bin: 'bin/gh',
  sha256: 'gh_${version}_checksums.txt',
};

function needOf(install: BinInstall) {
  return binNeedOf('gh', { install });
}

function zipOf(files: Readonly<Record<string, string>>): Uint8Array {
  const zip = new AdmZip();
  for (const [path, content] of Object.entries(files)) zip.addFile(path, Buffer.from(content));
  return new Uint8Array(zip.toBuffer());
}

describe('releaseTargetOf：这个平台要下载哪一份', () => {
  it('★ 按 平台-架构 挑资产，版本与校验和文件名里的 ${version} 都换掉', () => {
    const got = releaseTargetOf(needOf(GH), GH, { os: 'darwin', arch: 'arm64' });

    expect(got.ok).toBe(true);
    if (!got.ok) return;
    expect(got.target.asset).toBe('gh_2.106.0_macOS_arm64.zip');
    expect(got.target.url).toBe(
      'https://github.com/cli/cli/releases/download/v2.106.0/gh_2.106.0_macOS_arm64.zip',
    );
    expect(got.target.checksumUrl).toBe(
      'https://github.com/cli/cli/releases/download/v2.106.0/gh_2.106.0_checksums.txt',
    );
    expect(got.target.bin).toBe('bin/gh');
  });

  it('★ 三个平台各挑各的 —— 大小写与 amd64/x64 的差异写在声明里，代码里没有 if', () => {
    const assetOf = (os: 'darwin' | 'linux' | 'win32', arch: string): string | undefined => {
      const got = releaseTargetOf(needOf(GH), GH, { os, arch });
      return got.ok ? got.target.asset : undefined;
    };

    expect(assetOf('linux', 'x64')).toBe('gh_2.106.0_linux_amd64.tar.gz');
    expect(assetOf('win32', 'x64')).toBe('gh_2.106.0_windows_amd64.zip');
    expect(assetOf('darwin', 'x64')).toBe('gh_2.106.0_macOS_amd64.zip');
  });

  it('★ 写了 base 就走这个基址（镜像 / 私有源），没写还去 GitHub', () => {
    const mirroredInstall = { ...GH, base: 'https://mirror.example/acme' };
    const mirrored = releaseTargetOf(needOf(mirroredInstall), mirroredInstall, {
      os: 'darwin',
      arch: 'arm64',
    });

    expect(mirrored.ok).toBe(true);
    if (!mirrored.ok) return;
    expect(mirrored.target.url).toBe(
      'https://mirror.example/acme/releases/download/v2.106.0/gh_2.106.0_macOS_arm64.zip',
    );
    expect(mirrored.target.checksumUrl).toBe(
      'https://mirror.example/acme/releases/download/v2.106.0/gh_2.106.0_checksums.txt',
    );
  });

  it('★ 版本可以覆盖（按源上最新装，而不是照声明重装）', () => {
    const newer = releaseTargetOf(needOf(GH), GH, { os: 'darwin', arch: 'arm64', version: '2.107.0' });

    expect(newer.ok).toBe(true);
    if (!newer.ok) return;
    expect(newer.target.version).toBe('2.107.0');
    expect(newer.target.asset).toBe('gh_2.107.0_macOS_arm64.zip');
  });

  it('★ 这个平台没声明资产 → 说清写了哪些，不静默', () => {
    const got = releaseTargetOf(needOf(GH), GH, { os: 'linux', arch: 'arm64' });

    expect(got.ok).toBe(false);
    if (got.ok) return;
    expect(got.reason).toContain('linux-arm64');
    expect(got.reason).toContain('darwin-arm64');
  });

  it('platforms 限定了平台 → 别的平台直接说没准备', () => {
    const got = releaseTargetOf(needOf({ ...GH, platforms: ['darwin'] }), { ...GH, platforms: ['darwin'] }, {
      os: 'linux',
      arch: 'x64',
    });

    expect(got.ok).toBe(false);
    if (got.ok) return;
    expect(got.reason).toContain('linux');
  });

  it('架构与平台键归一：amd64 / x86_64 都算 x64', () => {
    expect(releaseArchOf('amd64')).toBe('x64');
    expect(releaseArchOf('x86_64')).toBe('x64');
    expect(releaseArchOf('aarch64')).toBe('arm64');
    expect(releaseAssetKeyOf('win32', 'x64')).toBe('win32-x64');
  });
});

describe('checksumOfAsset：从校验和文件里挑这一份', () => {
  const text = [
    `${'a'.repeat(64)}  gh_2.106.0_linux_amd64.tar.gz`,
    `${'b'.repeat(64)} *gh_2.106.0_macOS_arm64.zip`,
    '',
  ].join('\n');

  it('★ 认 sha256sum 的两种写法（带 * 的二进制模式）', () => {
    expect(checksumOfAsset(text, 'gh_2.106.0_macOS_arm64.zip')).toBe('b'.repeat(64));
    expect(checksumOfAsset('c'.repeat(64) + '  foo.zip', 'foo.zip')).toBe('c'.repeat(64));
  });

  it('没有这一份 → undefined；行格式不对也不猜', () => {
    expect(checksumOfAsset(text, 'gh_2.106.0_windows_amd64.zip')).toBeUndefined();
    expect(checksumOfAsset('not-a-checksum  foo.zip', 'foo.zip')).toBeUndefined();
  });
});

describe('installReleaseBin：下载、校验、解包、落盘', () => {
  const bytes = zipOf({ 'gh_2.106.0_macOS_arm64/bin/gh': 'gh-binary' });
  const checksums = new TextEncoder().encode(
    `${sha256Of(bytes)}  gh_2.106.0_macOS_arm64.zip\n`,
  );

  function ioOf(
    overrides: Partial<ReleaseInstallIo> = {},
  ): ReleaseInstallIo & { written: string[]; records: [string, unknown][] } {
    const written: string[] = [];
    const records: [string, unknown][] = [];
    return {
      written,
      records,
      download: async (url) => (url.endsWith('checksums.txt') ? checksums : bytes),
      write: async (path) => {
        written.push(path);
      },
      mkdir: async () => {},
      exists: () => true,
      record: async (path, record) => {
        records.push([path, record]);
      },
      ...overrides,
    };
  }

  const target = (() => {
    const got = releaseTargetOf(needOf(GH), GH, { os: 'darwin', arch: 'arm64' });
    if (!got.ok) throw new Error(got.reason);
    return got.target;
  })();

  it('★ 装好之后落在我们的 bin 目录，文件名就是命令名', async () => {
    const io = ioOf();
    const got = await installReleaseBin({ target, dir: '/w/bin', os: 'darwin', io });

    expect(got).toEqual({ ok: true, path: join('/w/bin', 'gh') });
    expect(io.written).toEqual([join('/w/bin', 'gh')]);
    expect(io.records).toHaveLength(1);
    expect(io.records[0]?.[0]).toBe(join('/w/bin', '.gh.json'));
    expect(io.records[0]?.[1]).toMatchObject({ name: 'gh', repo: 'cli/cli', version: '2.106.0' });
  });

  it('★ 校验和对不上 → 一个字节都不落盘', async () => {
    const io = ioOf({
      download: async (url) => (url.endsWith('checksums.txt') ? new TextEncoder().encode(`${'0'.repeat(64)}  gh_2.106.0_macOS_arm64.zip`) : bytes),
    });

    const got = await installReleaseBin({ target, dir: '/w/bin', os: 'darwin', io });

    expect(got.ok).toBe(false);
    if (got.ok) return;
    expect(got.problem).toBe('checksum');
    expect(io.written).toEqual([]);
  });

  it('★ 归档里没有声明的 bin → entry，不静默装个空壳', async () => {
    const empty = zipOf({ 'gh/README.md': 'nothing here' });
    const io = ioOf({
      download: async (url) =>
        url.endsWith('checksums.txt')
          ? new TextEncoder().encode(`${sha256Of(empty)}  gh_2.106.0_macOS_arm64.zip`)
          : empty,
    });

    const got = await installReleaseBin({ target, dir: '/w/bin', os: 'darwin', io });

    expect(got.ok).toBe(false);
    if (got.ok) return;
    expect(got.problem).toBe('entry');
    expect(got.reason).toContain('bin/gh');
  });

  it('★ 网络失败 → network，带上是哪个资产', async () => {
    const got = await installReleaseBin({
      target,
      dir: '/w/bin',
      os: 'darwin',
      io: ioOf({
        download: async () => {
          throw new Error('ECONNRESET');
        },
      }),
    });

    expect(got.ok).toBe(false);
    if (got.ok) return;
    expect(got.problem).toBe('network');
    expect(got.reason).toContain('ECONNRESET');
  });

  it('★ 写完却读不到 → write（不假装成功）', async () => {
    const got = await installReleaseBin({
      target,
      dir: '/w/bin',
      os: 'darwin',
      io: ioOf({ exists: () => false }),
    });

    expect(got.ok).toBe(false);
    if (got.ok) return;
    expect(got.problem).toBe('write');
  });

  it('★ Windows 上落盘补 .exe', async () => {
    const winAsset = zipOf({ 'gh_2.106.0_windows_amd64/bin/gh.exe': 'pe-binary' });
    const win = releaseTargetOf(needOf(GH), GH, { os: 'win32', arch: 'x64' });
    if (!win.ok) throw new Error(win.reason);
    const io = ioOf({
      download: async (url) =>
        url.endsWith('checksums.txt')
          ? new TextEncoder().encode(`${sha256Of(winAsset)}  gh_2.106.0_windows_amd64.zip`)
          : winAsset,
    });

    const got = await installReleaseBin({ target: win.target, dir: 'C:\\w\\bin', os: 'win32', io });

    expect(got.ok).toBe(true);
    expect(io.written[0]?.endsWith('gh.exe')).toBe(true);
  });
});
