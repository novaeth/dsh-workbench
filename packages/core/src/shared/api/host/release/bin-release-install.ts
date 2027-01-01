import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { workbenchRoot } from '@dsh-workbench/shared/host-internal/data';
import { hostOsOf } from '@dsh-workbench/shared/host-internal/platform';
import { writeBytesFileAsync, writeJsonFileAsync } from '@dsh-workbench/shared/host-internal/runtime';
import {
  installReleaseBin,
  releaseFileNameOf,
  releaseRecordPathOf,
  releaseTargetOf,
} from '@dsh-workbench/shared/host-internal/supply';
import type { BinNeed } from '@dsh-workbench/shared/host-internal/unit';
import type { HostOs } from '@dsh-workbench/shared/contract/protocol/platform';

export interface ReleaseBinInstallerOptions {
  readonly root?: string | undefined;
  readonly os?: HostOs | undefined;
  readonly arch?: string | undefined;
  readonly fetchImpl?: typeof fetch | undefined;
  readonly timeoutMs?: number | undefined;
}

const DEFAULT_TIMEOUT_MS = 60_000;

export type ReleaseBinRemover = (name: string) => Promise<boolean>;

export type ReleaseBinInstaller = ((need: BinNeed, version?: string) => Promise<string>) & {
  remove: ReleaseBinRemover;
};

export function createReleaseBinInstaller(options: ReleaseBinInstallerOptions = {}): ReleaseBinInstaller {
  const root = options.root ?? workbenchRoot();
  const os = options.os ?? hostOsOf();
  const arch = options.arch ?? process.arch;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const dir = join(root, 'bin');

  async function download(url: string): Promise<Uint8Array> {
    const response = await fetchImpl(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { accept: 'application/octet-stream' },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`.trim());
    return new Uint8Array(await response.arrayBuffer());
  }

  const binDir = join(root, 'bin');
  async function remove(name: string): Promise<boolean> {
    const file = join(binDir, releaseFileNameOf(name, os));
    const record = releaseRecordPathOf(binDir, name);
    const existed = existsSync(file) || existsSync(record);
    rmSync(file, { force: true });
    rmSync(record, { force: true });
    return existed;
  }

  async function installOne(need: BinNeed, version?: string): Promise<string> {
    const install = need.install;
    if (install === undefined || install.kind !== 'release') {
      throw new Error(`${need.name} 没有声明发布产物（install.kind: "release"）`);
    }
    const resolved = releaseTargetOf(need, install, { os, arch, ...(version === undefined ? {} : { version }) });
    if (!resolved.ok) throw new Error(resolved.reason);
    const outcome = await installReleaseBin({
      target: resolved.target,
      dir,
      os,
      io: {
        download,
        write: async (path, bytes) => {
          mkdirSync(dirname(path), { recursive: true });
          await writeBytesFileAsync(path, bytes, { mode: 0o755 });
        },
        mkdir: async (path) => {
          mkdirSync(path, { recursive: true });
        },
        exists: (path) => existsSync(path),
        record: async (path, record) => {
          await writeJsonFileAsync(path, record);
        },
      },
    });
    if (!outcome.ok) throw new Error(outcome.reason);
    return outcome.path;
  }

  return Object.assign(installOne, { remove });
}

export function createReleaseBinRemover(options: ReleaseBinInstallerOptions = {}): ReleaseBinRemover {
  return (name) => createReleaseBinInstaller(options).remove(name);
}
