import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  hostOsOf,
  installReleaseBin,
  releaseTargetOf,
  workbenchRoot,
  writeBytesFileAsync,
} from '@dsh-workbench/shared/host';
import type { BinNeed } from '@dsh-workbench/shared/host';
import type { HostOs } from '@dsh-workbench/shared/contract/protocol/platform';

export interface ReleaseBinInstallerOptions {
  readonly root?: string | undefined;
  readonly os?: HostOs | undefined;
  readonly arch?: string | undefined;
  readonly fetchImpl?: typeof fetch | undefined;
  readonly timeoutMs?: number | undefined;
}

const DEFAULT_TIMEOUT_MS = 60_000;

export type ReleaseBinInstaller = (need: BinNeed) => Promise<string>;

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

  return async function install(need: BinNeed): Promise<string> {
    const install = need.install;
    if (install === undefined || install.kind !== 'release') {
      throw new Error(`${need.name} 没有声明发布产物（install.kind: "release"）`);
    }
    const resolved = releaseTargetOf(need, install, { os, arch });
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
      },
    });
    if (!outcome.ok) throw new Error(outcome.reason);
    return outcome.path;
  };
}
