import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { binNeedOf } from '@dsh-workbench/shared/testing';
import type { BinInstall } from '@dsh-workbench/shared/contract/needs';
import { createReleaseBinInstaller } from '../release/bin-release-install.js';

const ZIP = Buffer.from(
  'UEsDBBQAAAgIAHJmgl1TTJ37FAAAABIAAAAdAAAAZ2hfMi4xMDYuMF9tYWNPU19hcm02NC9iaW4vZ2hTVtRPyszTL87gSk3OyFdIz+ACAFBLAQIUAxQAAAgIAHJmgl1TTJ37FAAAABIAAAAdAAAAAAAAAAAAAACkgQAAAABnaF8yLjEwNi4wX21hY09TX2FybTY0L2Jpbi9naFBLBQYAAAAAAQABAEsAAABPAAAAAAA=',
  'base64',
);

const DIGEST = createHash('sha256').update(ZIP).digest('hex');

const GH: Extract<BinInstall, { kind: 'release' }> = {
  kind: 'release',
  repo: 'cli/cli',
  version: '2.106.0',
  assets: { 'darwin-arm64': 'gh_${version}_macOS_arm64.zip' },
  bin: 'bin/gh',
  sha256: 'gh_${version}_checksums.txt',
};

function fakeFetch(seen: string[]): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    seen.push(url);
    const body = url.endsWith('checksums.txt')
      ? Buffer.from(`${DIGEST}  gh_2.106.0_macOS_arm64.zip\n`)
      : ZIP;
    return new Response(new Uint8Array(body), { status: 200 });
  }) as typeof fetch;
}

describe('createReleaseBinInstaller：把发布产物装成我们的命令', () => {
  it('★ 下下来落进运行时 bin 目录，可执行位带上', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wb-release-'));
    const seen: string[] = [];
    const install = createReleaseBinInstaller({
      root,
      os: 'darwin',
      arch: 'arm64',
      fetchImpl: fakeFetch(seen),
    });

    const path = await install(binNeedOf('gh', { install: GH }));

    expect(path).toBe(join(root, 'bin', 'gh'));
    expect(existsSync(path)).toBe(true);
    expect(readFileSync(path, 'utf8')).toContain('echo gh');
    if (process.platform !== 'win32') expect(statSync(path).mode & 0o111).not.toBe(0);
    expect(seen[0]).toContain('/cli/cli/releases/download/v2.106.0/gh_2.106.0_macOS_arm64.zip');
  });

  it('★ 校验和对不上 → 一个字节都不落盘', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wb-release-'));
    const install = createReleaseBinInstaller({
      root,
      os: 'darwin',
      arch: 'arm64',
      fetchImpl: (async (input: string | URL | Request) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        const body = url.endsWith('checksums.txt')
          ? Buffer.from(`${'0'.repeat(64)}  gh_2.106.0_macOS_arm64.zip\n`)
          : ZIP;
        return new Response(new Uint8Array(body), { status: 200 });
      }) as typeof fetch,
    });

    await expect(install(binNeedOf('gh', { install: GH }))).rejects.toThrow('摘要对不上');
    expect(existsSync(join(root, 'bin', 'gh'))).toBe(false);
  });

  it('★ 这个平台没声明资产 → 拒绝得明白，不去猜别人的资产名', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wb-release-'));
    const install = createReleaseBinInstaller({
      root,
      os: 'linux',
      arch: 'arm64',
      fetchImpl: fakeFetch([]),
    });

    await expect(install(binNeedOf('gh', { install: GH }))).rejects.toThrow('linux-arm64');
  });
});
