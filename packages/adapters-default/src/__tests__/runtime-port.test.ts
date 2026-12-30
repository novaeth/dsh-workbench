import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { managedBinDirsOf, runtimeSeedPaths } from '@dsh-workbench/adapter-probe';
import { workbenchRoot } from '@dsh-workbench/shared/host-internal/data';
import { libsBinDir } from '@dsh-workbench/adapter-runtime';
import { createRuntimePort, prependRuntimePath, runtimePathDirs } from '../runtime-port.js';

describe('运行时上 PATH：顺序就是优先级', () => {
  it('★ 自己那份 opencli 排最前，共用依赖其次，入口目录最后', () => {
    expect(runtimePathDirs(runtimeSeedPaths('/dsh/workbench'))).toEqual([
      join('/dsh/workbench', 'opencli', 'bin'),
      libsBinDir(),
      join('/dsh/workbench', 'bin'),
    ]);
  });

  it('★ 拼进 PATH 的每个目录都算「我们的」——探针认的清单不会比 PATH 窄', () => {
    const root = workbenchRoot();
    const managed = managedBinDirsOf(root, 'darwin', () => false);

    for (const dir of runtimePathDirs(runtimeSeedPaths(root))) expect(managed).toContain(dir);
  });

  it('★ 前插之后，子进程按名字找 opencli 命中的是运行时那份', () => {
    const env = { PATH: `/usr/bin${delimiter}/bin` };
    prependRuntimePath(runtimeSeedPaths('/dsh/workbench'), env);

    expect(env.PATH.split(delimiter).slice(0, 3)).toEqual([
      join('/dsh/workbench', 'opencli', 'bin'),
      libsBinDir(),
      join('/dsh/workbench', 'bin'),
    ]);
  });

  it('PATH 已经接好了就不重复插（不越跑越长）', () => {
    const env: NodeJS.ProcessEnv = {};
    expect(prependRuntimePath(runtimeSeedPaths('/dsh/workbench'), env)).toHaveLength(3);
    expect(prependRuntimePath(runtimeSeedPaths('/dsh/workbench'), env)).toEqual([]);
    expect(env.PATH?.split(delimiter)).toHaveLength(3);
  });
});
describe('浏览器扩展：端口只做转交', () => {
  const roots: string[] = [];

  function temp(): string {
    const dir = mkdtempSync(join(tmpdir(), 'wb-port-ext-'));
    roots.push(dir);
    return dir;
  }

  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  it('★ env 指到有效目录 → 直接返回它，不碰稳定目录', () => {
    const asked = temp();
    writeFileSync(join(asked, 'manifest.json'), JSON.stringify({ manifest_version: 3, version: '1.0.99' }));
    const stable = join(temp(), 'extension');
    const port = createRuntimePort({
      extension: { env: { DSH_WB_OPENCLI_EXTENSION: asked }, stableDir: stable, bundledDir: join(asked, 'nope') },
    });

    const found = port.browserExtension?.({} as never);

    expect(found).toEqual({ dir: asked, version: '1.0.99', source: 'env' });
    expect(existsSync(stable)).toBe(false);
  });
});

describe('前台应用：端口只做转交', () => {
  it('★ 没有 seam 时 frontApp / bringToFront / raiseBrowser 都安全返回', async () => {
    const port = createRuntimePort();
    const ctx = { get: () => undefined } as never;

    expect(await port.frontApp?.(ctx)).toBeUndefined();
    expect(await port.bringToFront?.(ctx, 'com.apple.TextEdit')).toBe(false);
    expect(await port.raiseBrowser?.(ctx)).toBe(false);
  });
});

describe('探针状态：每个 runtime port 一份', () => {
  it('★ 两个端口各自记桥事实，不互相串', () => {
    const first = createRuntimePort();
    const second = createRuntimePort();

    first.probeInstance.rememberBridgeFacts({ connected: true, extension: '1.2.3' });

    expect(first.probeInstance.lastBridgeFacts()).toEqual({ connected: true, extension: '1.2.3' });
    expect(second.probeInstance.lastBridgeFacts()).toBeUndefined();
    expect(first.probeInstance).not.toBe(second.probeInstance);
  });
});
