import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OPENCLI_CATALOG_ENV, OPENCLI_PIN, OPENCLI_REGISTRY_ENV } from '../../foundation/opencli-identity.js';

async function load(dshHome: string, home: string) {
  vi.resetModules();
  vi.stubEnv('DSH_HOME', dshHome);
  vi.stubEnv('HOME', home);
  vi.stubEnv('USERPROFILE', home);
  const [status, paths, runtime] = await Promise.all([
    import('../opencli-status.js'),
    import('../../foundation/paths.js'),
    import('../opencli-runtime.js'),
  ]);
  return { ...status, ...paths, ...runtime };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('opencli 隔离运行时', () => {
  it('三条路径都从 $DSH_HOME 推（与 wrapper 必须一致）', async () => {
    const runtime = await load('/tmp/dshhome', '/tmp/realhome');
    const root = join('/tmp/dshhome', 'workbench', 'opencli');

    expect(runtime.isolatedRoot()).toBe(root);
    expect(runtime.isolatedHome()).toBe(join(root, 'home'));
    expect(runtime.toolchainDir()).toBe(join(root, 'toolchain'));
  });

  it('DSH_HOME 为空 → 退回 $HOME/.dsh（与 wrapper 的 `${DSH_HOME:-…}` 同义）', async () => {
    const runtime = await load('', '/tmp/realhome');

    expect(runtime.isolatedRoot()).toBe(join('/tmp/realhome', '.dsh', 'workbench', 'opencli'));
  });

  it('★ 安装命令装进**隔离前缀**且钉住版本 —— 不是 npm i -g；store 由执行缝 env 钉住，不手写', async () => {
    const runtime = await load('/tmp/dshhome', '/tmp/realhome');
    const command = runtime.isolatedInstallCommand();

    const root = join('/tmp/dshhome', 'workbench', 'opencli');
    expect(command).toContain(`--dir '${join(root, 'toolchain')}'`);
    expect(command).toContain(`@jackwener/opencli@${OPENCLI_PIN}`);
    expect(command).not.toContain(' -g');
    expect(command).not.toContain('--store-dir');
    expect(command).toContain('--allow-build=@jackwener/opencli');
    expect(command).toContain('--save-exact');
    expect(command).toContain('--config.update-notifier=false');
  });

  it('DSH_WORKBENCH_HOME 优先（新 profile 用自己那份隔离运行时）', async () => {
    const runtime = await load('/tmp/dshhome', '/tmp/realhome');
    vi.stubEnv('DSH_WORKBENCH_HOME', '/tmp/dshhome/workbench-2');
    expect(runtime.isolatedRoot()).toBe(join('/tmp/dshhome/workbench-2', 'opencli'));
  });

  it('★ 对外给的入口是**稳定路径**（软链），不依赖本仓库在哪', async () => {
    const runtime = await load('/tmp/dshhome', '/tmp/realhome');

    expect(runtime.isolatedOpencliPathOf()).toBe(
      join('/tmp/dshhome', 'workbench', 'opencli', 'bin', process.platform === 'win32' ? 'opencli.cmd' : 'opencli'),
    );
  });

  it('catalog 路径在隔离工具链里，OPENCLI_CATALOG_ENV 可覆盖', async () => {
    const runtime = await load('/tmp/dshhome', '/tmp/realhome');
    const root = join('/tmp/dshhome', 'workbench', 'opencli');
    expect(runtime.cliCatalogPath()).toBe(
      join(root, 'toolchain', 'node_modules', '@jackwener', 'opencli', 'cli-manifest.json'),
    );
    vi.stubEnv(OPENCLI_CATALOG_ENV, '/tmp/alt-manifest.json');
    expect(runtime.cliCatalogPath()).toBe('/tmp/alt-manifest.json');
  });
});

describe('Desktop 无 npm 时的 pnpm 安装命令', () => {
  it('★ 装进同一个隔离目录、钉住版本，并允许 opencli 的 postinstall；不手写 store', async () => {
    const runtime = await load('/tmp/dshhome', '/tmp/realhome');
    const command = runtime.isolatedPnpmInstallCommand('/Applications/Test.app/Contents/Resources/pnpm.cjs');

    expect(command).toContain('/Applications/Test.app/Contents/Resources/pnpm.cjs');
    const root = join('/tmp/dshhome', 'workbench', 'opencli');
    expect(command).toContain(`add --dir '${join(root, 'toolchain')}'`);
    expect(command).toContain(`@jackwener/opencli@${OPENCLI_PIN}`);
    expect(command).not.toContain('--store-dir');
    expect(command).toContain('--allow-build=@jackwener/opencli');
    expect(command).toContain('--save-exact');
    expect(command).toContain('--config.update-notifier=false');
    expect(command).not.toContain('npm i');
  });
});

describe('toolchainNpmrcOf', () => {
  it('默认、空串、自定义与非法 registry 都落到可用镜像', async () => {
    const runtime = await load('/tmp/dshhome', '/tmp/realhome');
    expect(runtime.toolchainNpmrcOf()).toContain('registry=https://registry.npmjs.org/');
    vi.stubEnv(OPENCLI_REGISTRY_ENV, '');
    expect(runtime.toolchainNpmrcOf()).toContain('registry=https://registry.npmjs.org/');
    vi.stubEnv(OPENCLI_REGISTRY_ENV, ' https://mirror.example/npm/ ');
    expect(runtime.toolchainNpmrcOf()).toContain('registry=https://mirror.example/npm/');
    vi.stubEnv(OPENCLI_REGISTRY_ENV, 'not a registry');
    expect(runtime.toolchainNpmrcOf()).toContain('registry=https://registry.npmjs.org/');
  });
});
