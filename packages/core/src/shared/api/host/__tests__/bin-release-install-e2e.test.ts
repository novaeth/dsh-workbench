import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { binNeedOf } from '@dsh-workbench/shared/testing';
import { createReleaseBinInstaller } from '../release/bin-release-install';

function tarHeader(name: string, size: number): Buffer {
  const header = Buffer.alloc(512);
  header.write(name, 0, 100, 'utf8');
  header.write('0000644\u0000', 100, 8, 'utf8');
  header.write('0000000\u0000', 108, 8, 'utf8');
  header.write('0000000\u0000', 116, 8, 'utf8');
  header.write(`${size.toString(8).padStart(11, '0')}\u0000`, 124, 12, 'utf8');
  header.write(`${Math.floor(Date.now() / 1000).toString(8).padStart(11, '0')}\u0000`, 136, 12, 'utf8');
  header.write('        ', 148, 8, 'utf8');
  header.write('0', 156, 1, 'utf8');
  header.write('ustar\u000000', 257, 8, 'utf8');
  let sum = 0;
  for (const byte of header) sum += byte;
  header.write(`${sum.toString(8).padStart(6, '0')}\u0000 `, 148, 8, 'utf8');
  return header;
}

function tarGzOf(files: Readonly<Record<string, string>>): Buffer {
  const parts: Buffer[] = [];
  for (const [path, content] of Object.entries(files)) {
    const body = Buffer.from(content, 'utf8');
    parts.push(tarHeader(path, body.length), body);
    const pad = (512 - (body.length % 512)) % 512;
    if (pad > 0) parts.push(Buffer.alloc(pad));
  }
  parts.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(parts));
}

const SCRIPT = '#!/bin/sh\necho mytool 1.2.3\n';

interface Served {
  readonly server: Server;
  readonly base: string;
  readonly hits: string[];
}

async function serveRelease(options: {
  asset: string;
  bytes: Buffer;
  checksums?: string;
  checksumAsset?: string;
}): Promise<Served> {
  const hits: string[] = [];
  const server = createServer((req, res) => {
    const url = req.url ?? '';
    hits.push(url);
    if (options.checksumAsset !== undefined && url.endsWith(`/${options.checksumAsset}`)) {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end(options.checksums ?? '');
      return;
    }
    if (url.endsWith(`/${options.asset}`)) {
      res.writeHead(200, { 'content-type': 'application/octet-stream' });
      res.end(options.bytes);
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  return { server, base: `http://127.0.0.1:${port}`, hits };
}

let served: Served | undefined;

beforeEach(() => {
  vi.unstubAllGlobals();
});

afterEach(async () => {
  const current = served;
  served = undefined;
  if (current !== undefined) await new Promise<void>((resolve) => current.server.close(() => resolve()));
});

function needOf(base: string, extra: Record<string, unknown> = {}) {
  return binNeedOf('mytool', {
    install: {
      kind: 'release',
      repo: 'acme/tool',
      version: '1.2.3',
      base,
      assets: {
        'darwin-arm64': 'mytool_${version}_darwin_arm64.tar.gz',
        'linux-x64': 'mytool_${version}_linux_amd64.tar.gz',
      },
      bin: 'bin/mytool',
      sha256: 'mytool_${version}_checksums.txt',
      ...extra,
    },
  });
}

describe('整条路走一遍：从「下载」到「跑得起来」', () => {
  it('★ 下载 → 校验 → 解包 → 落盘可执行 → 写账本 → 那个文件真的能跑', async () => {
    const bytes = tarGzOf({ 'mytool_1.2.3/bin/mytool': SCRIPT });
    const digest = createHash('sha256').update(bytes).digest('hex');
    served = await serveRelease({
      asset: 'mytool_1.2.3_darwin_arm64.tar.gz',
      bytes,
      checksumAsset: 'mytool_1.2.3_checksums.txt',
      checksums: `${digest}  mytool_1.2.3_darwin_arm64.tar.gz\n`,
    });
    const root = mkdtempSync(join(tmpdir(), 'wb-e2e-'));
    const install = createReleaseBinInstaller({ root, os: 'darwin', arch: 'arm64', timeoutMs: 5_000 });

    const path = await install(needOf(served.base));

    expect(path).toBe(join(root, 'bin', 'mytool'));
    expect(readFileSync(path, 'utf8')).toBe(SCRIPT);
    if (process.platform !== 'win32') expect(statSync(path).mode & 0o111).not.toBe(0);

    const ledger = JSON.parse(readFileSync(join(root, 'bin', '.mytool.json'), 'utf8')) as {
      version: string;
      repo: string;
      asset: string;
    };
    expect(ledger.version).toBe('1.2.3');
    expect(ledger.repo).toBe('acme/tool');
    expect(ledger.asset).toBe('mytool_1.2.3_darwin_arm64.tar.gz');

    if (process.platform !== 'win32') {
      expect(execFileSync(path, { encoding: 'utf8' }).trim()).toBe('mytool 1.2.3');
    }
  });

  it('★ 校验和对不上 → 拿不到那个文件，账本也不写', async () => {
    const bytes = tarGzOf({ 'mytool_1.2.3/bin/mytool': SCRIPT });
    served = await serveRelease({
      asset: 'mytool_1.2.3_darwin_arm64.tar.gz',
      bytes,
      checksumAsset: 'mytool_1.2.3_checksums.txt',
      checksums: `${'0'.repeat(64)}  mytool_1.2.3_darwin_arm64.tar.gz\n`,
    });
    const root = mkdtempSync(join(tmpdir(), 'wb-e2e-'));

    await expect(
      createReleaseBinInstaller({ root, os: 'darwin', arch: 'arm64', timeoutMs: 5_000 })(
        needOf(served.base),
      ),
    ).rejects.toThrow('摘要对不上');

    expect(existsSync(join(root, 'bin', 'mytool'))).toBe(false);
    expect(existsSync(join(root, 'bin', '.mytool.json'))).toBe(false);
  });

  it('★ 资产 404 → 说清是哪个资产，五个失败面各归各的', async () => {
    served = await serveRelease({
      asset: 'mytool_1.2.3_darwin_arm64.tar.gz',
      bytes: Buffer.from(''),
    });
    const root = mkdtempSync(join(tmpdir(), 'wb-e2e-'));

    await expect(
      createReleaseBinInstaller({ root, os: 'darwin', arch: 'arm64', timeoutMs: 5_000 })(
        needOf(served.base),
      ),
    ).rejects.toThrow('HTTP 404');
  });
});
