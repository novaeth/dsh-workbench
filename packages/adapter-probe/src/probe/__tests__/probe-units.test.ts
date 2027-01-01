import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeShell } from '@dsh-workbench/shared/testing';
import { type NeedProbeInput } from '@dsh-workbench/shared/host-internal/unit';
import { createSeam, type Seam } from '@dsh-workbench/shared/host-internal/seam';
import type { HostOs } from '@dsh-workbench/shared/contract/protocol/platform';
import { extensionNeedOf, envNeedOf, binNeedOf } from '@dsh-workbench/shared/testing';
import type { Need, NeedState } from '@dsh-workbench/shared/host-internal/unit';
import { createProbePort, type ProbeContext, type WorkbenchProbePort } from '../../index.js';

function seamFor(shell: Parameters<typeof createSeam>[0]['shell']) {
  return createSeam({ shell, runtimeRoot: '/tmp/wb-seam-test' });
}

let probeUnits: WorkbenchProbePort['probeUnits'];

beforeEach(() => {
  probeUnits = createProbePort().probeUnits;
});

async function probeUnitCommands(options: {
  seam: Seam;
  runtimeCommands?: Readonly<Record<string, string>>;
  unit: NeedProbeInput;
  force?: boolean;
  catalog?: readonly NeedProbeInput[];
  platform?: HostOs;
}) {
  const units = options.catalog ?? [options.unit];
  const found = await probeUnits({
    seam: options.seam,
    runtimeCommands: options.runtimeCommands ?? {},
    units,
    force: options.force,
    platform: options.platform,
  });
  return found.find((item) => item.unit === options.unit.unit)!;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});

const homes: string[] = [];

const RUNTIMES = { 'fake-runtime': 'opencli' } as const;
const listOf = (commands: string[], name = 'demo') => ({
  stdout: JSON.stringify(commands.map((command) => ({ site: name, name: command }))),
});

function seedSite(name: string): void {
  const home = mkdtempSync(join(tmpdir(), 'wb-probe-sites-'));
  homes.push(home);
  vi.stubEnv('DSH_HOME', home);
  for (const site of name.split(',')) {
    const dir = join(home, 'workbench', 'opencli', 'home', '.opencli', 'clis', site);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'opencli-plugin.json'),
      JSON.stringify({ name: site, version: '1.0.0' }),
      'utf8',
    );
  }
}

function seedSitesFrom(
  responses: Parameters<typeof createFakeShell>[0],
): void {
  if (!Array.isArray(responses)) return;
  const names: string[] = [];
  for (const response of responses) {
    if (typeof response !== 'object' || response === null || !('stdout' in response)) continue;
    const stdout = typeof response.stdout === 'string' ? response.stdout : '';
    try {
      const parsed: unknown = JSON.parse(stdout);
      if (!Array.isArray(parsed)) continue;
      for (const row of parsed) {
        if (typeof row === 'object' && row !== null && typeof (row as { site?: unknown }).site === 'string') {
          names.push((row as { site: string }).site);
        }
      }
    } catch {
      continue;
    }
  }
  if (names.length > 0) seedSite([...new Set(names)].join(','));
}
const stateOf = (capability: { needs: readonly NeedState[] }, kind: string, name: string) =>
  capability.needs.find((need) => need.kind === kind && need.name === name);

const MANAGED = ['/opt/workbench/bin'] as const;

function latestFetch(versions: Readonly<Record<string, string>>): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const repo = /\/repos\/(.+)\/releases\/latest$/.exec(url)?.[1] ?? '';
    const version = versions[repo];
    if (version === undefined) return new Response('{}', { status: 404 });
    return new Response(JSON.stringify({ tag_name: `v${version}` }), { status: 200 });
  }) as typeof fetch;
}

function releaseInstall(version: string): Extract<Need, { kind: 'bin' }>['install'] {
  return {
    kind: 'release',
    repo: 'cli/cli',
    version,
    assets: { 'darwin-arm64': `gh_${version}_macOS_arm64.zip`, 'linux-x64': `gh_${version}_linux_amd64.tar.gz` },
    bin: 'bin/gh',
  };
}

function ledgerRoot(versions: Readonly<Record<string, string>>): string {
  const dir = mkdtempSync(join(tmpdir(), 'wb-ledger-'));
  for (const [name, version] of Object.entries(versions)) {
    writeFileSync(
      join(dir, `.${name}.json`),
      JSON.stringify({ name, repo: 'cli/cli', version, asset: 'x.zip', at: 1 }),
    );
  }
  return dir;
}

async function probeOne(
  needs: readonly Need[],
  responses: Parameters<typeof createFakeShell>[0] = [],
  options: {
    runtimeCommands?: Readonly<Record<string, string>>;
    managedBinDirs?: readonly string[];
    binRoot?: string;
    latest?: Readonly<Record<string, string>>;
    context?: ProbeContext;
  } = {},
) {
  seedSitesFrom(responses);
  const fake = createFakeShell(responses);
  const found = await probeUnits({
    seam: seamFor(fake.shell),
    runtimeCommands: options.runtimeCommands ?? RUNTIMES,
    units: [{ unit: 'u', needs }],
    force: true,
    managedBinDirs: options.managedBinDirs ?? MANAGED,
    ...(options.binRoot === undefined ? {} : { binRoot: options.binRoot }),
    fetchLatest: latestFetch(options.latest ?? {}),
    ...(options.context === undefined ? {} : { context: options.context }),
  });
  return { fake, capability: found[0]! };
}

describe('probeUnits：extension 一类', () => {
  it('★ 没声明 needs 的单元也给结论（ok / 空 needs）—— 详情页据此说「没有其他依赖」', async () => {
    const { capability } = await probeOne([]);

    expect(capability).toMatchObject({ unit: 'u', status: 'ok', needs: [] });
  });

  it('命令齐了 → need ok、unit ok', async () => {
    const { capability } = await probeOne(
      [extensionNeedOf('demo', { commands: ['issues', 'issue-detail'] })],
      [listOf(['issues', 'issue-detail'])],
    );

    expect(capability.status).toBe('ok');
    expect(stateOf(capability, 'extension', 'demo')).toMatchObject({ status: 'ok' });
  });

  it('插件在但命令缺 → need outdated，列出缺哪几个（不是含糊的"失败"）', async () => {
    const { capability } = await probeOne(
      [extensionNeedOf('demo', { commands: ['issues', 'issue-detail'] })],
      [listOf(['issues'])],
    );

    const state = stateOf(capability, 'extension', 'demo');
    expect(capability.status).toBe('outdated');
    expect(state?.status).toBe('outdated');
    expect(state?.missing).toEqual(['issue-detail']);
    expect(state?.command).toBeUndefined();
  });

  it('插件不在 → need missing，unit missing', async () => {
    const { capability } = await probeOne(
      [extensionNeedOf('demo', { sources: [{ kind: 'git', url: 'git@x:demo.git' }] })],
      [{ stdout: '[]' }],
    );

    const state = stateOf(capability, 'extension', 'demo');
    expect(capability.status).toBe('missing');
    expect(state?.status).toBe('missing');
    expect(state?.provision).toBe('ready');
    expect(state?.command).toContain('git@x:demo.git');
  });

  it('执行缝坏了 → need unchecked（带原因），且不谎报"缺命令"', async () => {
    seedSite('demo');
    const { capability } = await probeOne(
      [extensionNeedOf('demo')],
      [{ failWith: new Error('shell 挂了') }],
    );

    const state = stateOf(capability, 'extension', 'demo');
    expect(capability.status).toBe('unchecked');
    expect(state?.status).toBe('unchecked');
    expect(state?.detail).toContain('shell 挂了');
    expect(state?.missing).toBeUndefined();
  });

  it('退出码 0 但输出读不懂 → unchecked（"我读不懂"，不是"你没装插件"）', async () => {
    seedSite('demo');
    const { capability } = await probeOne([extensionNeedOf('demo')], [{ stdout: '不是 JSON' }]);

    expect(capability.status).toBe('unchecked');
    expect(stateOf(capability, 'extension', 'demo')?.detail).toContain('读不懂');
  });

  it('plugin list 退出码非 0 → unchecked，detail 带退出码与 stderr（不把原因吞掉）', async () => {
    seedSite('demo');
    const { capability } = await probeOne(
      [extensionNeedOf('demo')],
      [{ exitCode: 1, stdout: '', stderr: "opencli: unknown option '-f json'" }],
    );

    const state = stateOf(capability, 'extension', 'demo');
    expect(capability.status).toBe('unchecked');
    expect(state?.detail).toContain('退出码 1');
    expect(state?.detail).toContain("unknown option '-f json'");
  });

  it('plugin list 超时 → unchecked，detail 说清多少秒没返回', async () => {
    seedSite('demo');
    const { capability } = await probeOne(
      [extensionNeedOf('demo')],
      [{ timedOut: true, exitCode: null, stdout: '', stderr: '' }],
    );

    const state = stateOf(capability, 'extension', 'demo');
    expect(state?.status).toBe('unchecked');
    expect(state?.detail).toContain('没返回');
  });

  it('★ 每一份安装都必须**报名字**：名字对不上就是"没装"', async () => {
    const { capability } = await probeOne(
      [extensionNeedOf('demo')],
      [listOf(['x'], 'other')],
    );

    expect(stateOf(capability, 'extension', 'demo')?.status).toBe('missing');
  });

  it('★ 三个单元只跑**一次** plugin list（同一份机器事实）', async () => {
    seedSite('demo');
    const fake = createFakeShell([listOf(['issues'])]);
    const units = ['a', 'b', 'c'].map((unit) => ({ unit, needs: [extensionNeedOf('demo')] }));

    const found = await probeUnits({ seam: seamFor(fake.shell), runtimeCommands: RUNTIMES, units, force: true });

    expect(found).toHaveLength(3);
    expect(fake.calls).toHaveLength(1);
  });

  it('零插件的机器上探出来是 missing（该装），不是 unchecked', async () => {
    const { capability } = await probeOne([extensionNeedOf('demo')], [{ stdout: '[]' }]);

    expect(capability.status).toBe('missing');
  });

  it('不认识的运行时 → need unchecked，说清是运行时没探法', async () => {
    const { capability } = await probeOne(
      [extensionNeedOf('demo', { runtime: 'future-cli' })],
      [],
      { runtimeCommands: {} },
    );

    const state = stateOf(capability, 'extension', 'demo');
    expect(state?.status).toBe('unchecked');
    expect(state?.detail).toContain('future-cli');
  });
});

describe('probeUnits：provision / update 的事实', () => {
  it('插件不在 + git 来源 → provision=ready，命令就是那一条 spec', async () => {
    const { capability } = await probeOne(
      [extensionNeedOf('demo', { sources: [{ kind: 'git', url: 'git@x:demo.git' }] })],
      [{ stdout: '[]' }],
    );

    expect(stateOf(capability, 'extension', 'demo')?.command).toContain("git clone 'git@x:demo.git'");
  });

  it('local 来源 + 环境变量设了 → provision=ready，命令里是那一条路径', async () => {
    const { capability } = await probeOne(
      [extensionNeedOf('demo', { sources: [{ kind: 'local', env: 'DSH_WORKBENCH_TEST_PLUGIN' }] })],
      [{ stdout: '[]' }],
      { context: { env: { DSH_WORKBENCH_TEST_PLUGIN: '/opt/plugin' }, platform: 'linux' } },
    );

    const state = stateOf(capability, 'extension', 'demo');
    expect(state?.provision).toBe('ready');
    expect(state?.command).toContain('/opt/plugin');
  });

  it('★ local 来源但环境变量没设 → provision=env-missing（界面据此给能照做的话）', async () => {
    const { capability } = await probeOne(
      [extensionNeedOf('demo', { sources: [{ kind: 'local', env: 'DSH_WORKBENCH_TEST_UNSET' }] })],
      [{ stdout: '[]' }],
      { context: { env: {}, platform: 'linux' } },
    );

    expect(stateOf(capability, 'extension', 'demo')?.provision).toBe('env-missing');
  });

  it('插件不在但**没声明来源** → provision=not-declared（不许猜地址去装）', async () => {
    const { capability } = await probeOne([extensionNeedOf('demo')], [{ stdout: '[]' }]);

    expect(stateOf(capability, 'extension', 'demo')?.provision).toBe('not-declared');
  });

  it('缺必需命令（版本旧）但没有声明来源 → 不凭空拼升级命令', async () => {
    seedSite('demo');
    const { capability } = await probeOne(
      [extensionNeedOf('demo', { commands: ['issues'] })],
      [listOf([])],
    );

    expect(stateOf(capability, 'extension', 'demo')?.command).toBeUndefined();
  });

  it('都齐 → 没有命令', async () => {
    const { capability } = await probeOne([extensionNeedOf('demo')], [listOf(['demo-read'])]);

    expect(stateOf(capability, 'extension', 'demo')?.command).toBeUndefined();
  });
});

describe('probeUnits：bin / env 两类', () => {
  it('★★ bin 不在 PATH → need missing + 命令名，且不跑 plugin list', async () => {
    const { fake, capability } = await probeOne([binNeedOf('gitops')], [{ exitCode: 1, stdout: '' }]);

    expect(capability.status).toBe('missing');
    expect(stateOf(capability, 'bin', 'gitops')).toMatchObject({ status: 'missing' });
    expect(fake.commands().some((line) => line.includes('plugin list'))).toBe(false);
  });

  it('★★ 探测超时 → unchecked，不判 missing，也不给安装命令', async () => {
    const { capability } = await probeOne(
      [
        binNeedOf('gitops', {
          install: { kind: 'command', line: 'brew install acme/tap/gitops', platforms: [process.platform] },
        }),
      ],
      [{ timedOut: true, exitCode: 1 }],
    );

    expect(stateOf(capability, 'bin', 'gitops')).toMatchObject({ status: 'unchecked' });
    expect(stateOf(capability, 'bin', 'gitops')?.detail).toContain('稍后重试');
    expect(stateOf(capability, 'bin', 'gitops')?.command).toBeUndefined();
  });

  it('★ where 报 Access is denied → unchecked，不是 missing', async () => {
    const { capability } = await probeOne(
      [binNeedOf('gitops')],
      [{ exitCode: 1, stderr: 'Access is denied.\n' }],
    );

    expect(stateOf(capability, 'bin', 'gitops')).toMatchObject({ status: 'unchecked' });
    expect(stateOf(capability, 'bin', 'gitops')?.detail).toContain('稍后重试');
  });

  it('★ 探测进程起不来 → unchecked，不是 missing', async () => {
    const { capability } = await probeOne(
      [binNeedOf('gitops')],
      [{ failWith: new Error('spawn failed') }],
    );

    expect(stateOf(capability, 'bin', 'gitops')).toMatchObject({ status: 'unchecked' });
  });

  it('★ 作者声明了 install 且机器上缺 → 带上那条命令，界面才有得点', async () => {
    const { capability } = await probeOne(
      [
        binNeedOf('gitops', {
          install: { kind: 'command', line: 'brew install acme/tap/gitops', platforms: [process.platform] },
        }),
      ],
      [{ exitCode: 1, stdout: '' }],
    );

    expect(stateOf(capability, 'bin', 'gitops')).toMatchObject({
      status: 'missing',
      provision: 'ready',
      command: 'brew install acme/tap/gitops',
    });
  });

  it('★ install 是 npm 包 → 命令装进隔离运行时的共用依赖前缀（不碰全局）', async () => {
    const { capability } = await probeOne(
      [
        binNeedOf('gitops', {
          install: { kind: 'npm', package: 'opencli-workflow' },
        }),
      ],
      [{ exitCode: 1, stdout: '' }],
    );

    const state = stateOf(capability, 'bin', 'gitops');
    expect(state?.provision).toBe('ready');
    expect(state?.command).toContain('pnpm add --dir');
    expect(state?.command).toContain('opencli-workflow');
    expect(state?.command).not.toContain('--store-dir');
    expect(state?.command).not.toContain('-g');
  });

  it('平台对不上 → 不给命令（别教用户在 Windows 上跑 brew）', async () => {
    const other = process.platform === 'darwin' ? 'linux' : 'darwin';
    const { capability } = await probeOne(
      [binNeedOf('gitops', { install: { kind: 'command', line: 'brew install x', platforms: [other] } })],
      [{ exitCode: 1, stdout: '' }],
    );

    expect(stateOf(capability, 'bin', 'gitops')?.command).toBeUndefined();
    expect(stateOf(capability, 'bin', 'gitops')?.provision).toBeUndefined();
  });

  it('★ 默认只认我们运行时里的那份：命令在运行时目录 → ok', async () => {
    const { capability } = await probeOne([binNeedOf('gitops')], [
      { exitCode: 0, stdout: '/opt/workbench/bin/gitops\n' },
    ]);

    expect(stateOf(capability, 'bin', 'gitops')?.status).toBe('ok');
  });

  it('★ 机器上装了但不在我们的运行时里 → missing（默认作用域 runtime）', async () => {
    const { capability } = await probeOne([binNeedOf('gh')], [{ exitCode: 0, stdout: '/opt/homebrew/bin/gh\n' }]);

    const state = stateOf(capability, 'bin', 'gh');
    expect(state?.status).toBe('missing');
    expect(state?.detail).toContain('运行时里没有');
  });

  it('★ 有账本且版本一致 → 已安装并带上版本', async () => {
    const binRoot = ledgerRoot({ gh: '2.106.0' });
    const { capability } = await probeOne(
      [binNeedOf('gh', { install: releaseInstall('2.106.0') })],
      [{ exitCode: 0, stdout: '/opt/workbench/bin/gh\n' }],
      { binRoot },
    );

    const state = stateOf(capability, 'bin', 'gh');
    expect(state?.status).toBe('ok');
    expect(state?.installed).toBe('2.106.0');
    expect(state?.detail).toContain('2.106.0');
  });

  it('★ 账本里的版本跟模块要的不一样 → 谈不上新版本，只是「装的那份旧了」', async () => {
    const binRoot = ledgerRoot({ gh: '2.105.0' });
    const { capability } = await probeOne(
      [binNeedOf('gh', { install: releaseInstall('2.106.0') })],
      [{ exitCode: 0, stdout: '/opt/workbench/bin/gh\n' }],
      { binRoot },
    );

    const state = stateOf(capability, 'bin', 'gh');
    expect(state?.status).toBe('outdated');
    expect(state?.installed).toBe('2.105.0');
    expect(state?.latest).toBe('2.106.0');
    expect(state?.detail).toContain('模块要 2.106.0');
  });

  it('★ 源上有更新的版本 → 依赖行说「源上最新」，不是只比声明', async () => {
    const binRoot = ledgerRoot({ gh: '2.106.0' });
    const { capability } = await probeOne(
      [binNeedOf('gh', { install: releaseInstall('2.106.0') })],
      [{ exitCode: 0, stdout: '/opt/workbench/bin/gh\n' }],
      { binRoot, latest: { 'cli/cli': '2.107.0' } },
    );

    const state = stateOf(capability, 'bin', 'gh');
    expect(state?.status).toBe('outdated');
    expect(state?.installed).toBe('2.106.0');
    expect(state?.latest).toBe('2.107.0');
    expect(state?.detail).toContain('源上最新 2.107.0');
  });

  it('★ 源上就是装的那版 → 不误报', async () => {
    const binRoot = ledgerRoot({ gh: '2.106.0' });
    const { capability } = await probeOne(
      [binNeedOf('gh', { install: releaseInstall('2.106.0') })],
      [{ exitCode: 0, stdout: '/opt/workbench/bin/gh\n' }],
      { binRoot, latest: { 'cli/cli': '2.106.0' } },
    );

    expect(stateOf(capability, 'bin', 'gh')?.status).toBe('ok');
  });

  it('★ 查不到最新版（没网 / 限流）→ 不因此判旧，也不报错', async () => {
    const binRoot = ledgerRoot({ gh: '2.106.0' });
    const { capability } = await probeOne(
      [binNeedOf('gh', { install: releaseInstall('2.106.0') })],
      [{ exitCode: 0, stdout: '/opt/workbench/bin/gh\n' }],
      { binRoot },
    );

    expect(stateOf(capability, 'bin', 'gh')?.status).toBe('ok');
  });

  it('★ 命令在但没有账本（不是我们装的）→ 仍然可用，但不算版本', async () => {
    const { capability } = await probeOne(
      [binNeedOf('gh', { install: releaseInstall('2.106.0') })],
      [{ exitCode: 0, stdout: '/opt/workbench/bin/gh\n' }],
      { binRoot: ledgerRoot({}) },
    );

    const state = stateOf(capability, 'bin', 'gh');
    expect(state?.status).toBe('ok');
    expect(state?.installed).toBeUndefined();
  });

  it('★ 账本还在、文件没了 → missing，并说清是装过又丢的', async () => {
    const { capability } = await probeOne(
      [binNeedOf('gh', { install: releaseInstall('2.106.0') })],
      [{ exitCode: 1 }],
      { binRoot: ledgerRoot({ gh: '2.106.0' }) },
    );

    const state = stateOf(capability, 'bin', 'gh');
    expect(state?.status).toBe('missing');
    expect(state?.detail).toContain('记录里装过');
  });

  it('★ scope: machine 才认机器上的任意安装', async () => {
    const { capability } = await probeOne([binNeedOf('gh', { scope: 'machine' })], [
      { exitCode: 0, stdout: '/opt/homebrew/bin/gh\n' },
    ]);

    expect(stateOf(capability, 'bin', 'gh')?.status).toBe('ok');
  });

  it('★ scope: machine 缺命令时说「这台机器上找不到」，不说运行时', async () => {
    const { capability } = await probeOne([binNeedOf('gh', { scope: 'machine' })], [{ exitCode: 1 }]);

    const state = stateOf(capability, 'bin', 'gh');
    expect(state?.status).toBe('missing');
    expect(state?.detail).toContain('这台机器上找不到');
  });

  it('★ 运行时目录之外的同名命令不算：机器上有也不满足 runtime 作用域', async () => {
    const { capability } = await probeOne([binNeedOf('gitops')], [
      { exitCode: 0, stdout: '/usr/local/bin/gitops\n' },
    ]);

    expect(stateOf(capability, 'bin', 'gitops')?.status).toBe('missing');
  });

  it('★ 和运行时命令同名 → 不探（工作台自己的 opencli 不在 PATH 也算有）', async () => {
    const { fake, capability } = await probeOne([binNeedOf('opencli')], [], {
      runtimeCommands: { opencli: '/opt/workbench/bin/opencli' },
    });

    expect(stateOf(capability, 'bin', 'opencli')?.status).toBe('ok');
    expect(fake.commands().filter((line) => line.includes('command -v'))).toHaveLength(0);
  });

  it('env 设了 → ok；没设 → missing 且 secret 不回显值', async () => {
    const { capability } = await probeOne([
      envNeedOf('DSH_WORKBENCH_TEST_TOKEN'),
      envNeedOf('DSH_WORKBENCH_TEST_MISSING', { secret: true }),
    ], [], { context: { env: { DSH_WORKBENCH_TEST_TOKEN: 'super-secret' }, platform: 'linux' } });

    expect(stateOf(capability, 'env', 'DSH_WORKBENCH_TEST_TOKEN')?.status).toBe('ok');
    const missing = stateOf(capability, 'env', 'DSH_WORKBENCH_TEST_MISSING');
    expect(missing?.status).toBe('missing');
    expect(missing?.secret).toBe(true);
    expect(JSON.stringify(capability)).not.toContain('super-secret');
  });
});

describe('probeUnits：汇总', () => {
  it('required: false 缺了 → unit 仍 ok，need 仍报 missing', async () => {
    const { capability } = await probeOne([binNeedOf('nope', { required: false })], [{ exitCode: 1, stdout: '' }]);

    expect(capability.status).toBe('ok');
    expect(stateOf(capability, 'bin', 'nope')?.status).toBe('missing');
  });

  it('最坏的那条决定 unit status（missing 赢过 outdated）', async () => {
    seedSite('demo');
    const { capability } = await probeOne(
      [
        extensionNeedOf('demo', { commands: ['issues', 'detail'] }),
        binNeedOf('gitops'),
      ],
      (call) => (call.command.endsWith(' list --catalog -f json') ? listOf(['issues']) : { exitCode: 1, stdout: '' }),
    );

    expect(capability.status).toBe('missing');
    expect(stateOf(capability, 'extension', 'demo')?.status).toBe('outdated');
  });
});

describe('probeUnits：供给索引与冲突', () => {
  it('★★ 两个单元声明同一个插件、源不同 → 两家都 unchecked，不 last-wins', async () => {
    seedSite('demo');
    const fake = createFakeShell([listOf(['demo-read'])]);
    const units = [
      { unit: 'a', needs: [extensionNeedOf('demo', { sources: [{ kind: 'git', url: 'git@x:a.git' }] })] },
      { unit: 'b', needs: [extensionNeedOf('demo', { sources: [{ kind: 'git', url: 'git@x:b.git' }] })] },
    ];

    const found = await probeUnits({ seam: seamFor(fake.shell), runtimeCommands: RUNTIMES, units, force: true });

    for (const one of found) {
      const state = stateOf(one, 'extension', 'demo');
      expect(state?.status).toBe('unchecked');
      expect(state?.detail).toContain('来源冲突');
    }
    expect(fake.calls).toHaveLength(0);
  });

  it('★ 单单元入口给了 catalog 才看得见别人的声明；不给就只顾自己', async () => {
    const mine = extensionNeedOf('demo', { sources: [{ kind: 'git', url: 'git@x:a.git' }] });
    const theirs = extensionNeedOf('demo', { sources: [{ kind: 'git', url: 'git@x:b.git' }] });

    seedSite('demo');
    const alone = createFakeShell([listOf(['demo-read'])]);
    const solo = await probeUnitCommands({
      seam: seamFor(alone.shell),
      runtimeCommands: RUNTIMES,
      unit: { unit: 'a', needs: [mine] },
      force: true,
    });
    expect(stateOf(solo, 'extension', 'demo')?.status).toBe('ok');

    const together = createFakeShell([]);
    const conflicted = await probeUnitCommands({
      seam: seamFor(together.shell),
      runtimeCommands: RUNTIMES,
      unit: { unit: 'a', needs: [mine] },
      catalog: [
        { unit: 'a', needs: [mine] },
        { unit: 'b', needs: [theirs] },
      ],
      force: true,
    });
    expect(stateOf(conflicted, 'extension', 'demo')?.status).toBe('unchecked');
  });
});

describe('probeUnits：缓存与并发', () => {
  it('结果记在进程内：第二次不再跑命令，force 才重探', async () => {
    seedSite('demo');
    const fake = createFakeShell([listOf(['demo-read']), listOf(['demo-read'])]);
    const unit = { unit: 'u', needs: [extensionNeedOf('demo')] };

    await probeUnits({ seam: seamFor(fake.shell), runtimeCommands: RUNTIMES, units: [unit], force: true });
    await probeUnits({ seam: seamFor(fake.shell), runtimeCommands: RUNTIMES, units: [unit] });
    expect(fake.calls).toHaveLength(1);

    await probeUnits({ seam: seamFor(fake.shell), runtimeCommands: RUNTIMES, units: [unit], force: true });
    expect(fake.calls).toHaveLength(2);
  });

  it('★ 同一批并发探只发一轮 plugin list，两边拿到同一份', async () => {
    seedSite('demo');
    const fake = createFakeShell([listOf(['demo-read'])]);
    const unit = { unit: 'u', needs: [extensionNeedOf('demo')] };

    const [first, second] = await Promise.all([
      probeUnits({ seam: seamFor(fake.shell), runtimeCommands: RUNTIMES, units: [unit], force: true }),
      probeUnits({ seam: seamFor(fake.shell), runtimeCommands: RUNTIMES, units: [unit] }),
    ]);

    expect(fake.calls).toHaveLength(1);
    expect(first).toEqual(second);
  });
});

describe('跨平台的命令形态', () => {
  it('★ win32 的 bin 探测走 where.exe（PowerShell 里 where 是 Where-Object 的别名）', async () => {
    const fake = createFakeShell((call) =>
      call.command.startsWith('where.exe ')
        ? { exitCode: 0, stdout: 'C:\\workbench\\bin\\gh.exe\n' }
        : { exitCode: 1 },
    );

    const found = await probeUnits({
      seam: seamFor(fake.shell),
      runtimeCommands: RUNTIMES,
      units: [{ unit: 'u', needs: [binNeedOf('gh')] }],
      force: true,
      platform: 'win32',
      managedBinDirs: ['C:\\workbench\\bin'],
    });

    expect(fake.commands()).toEqual(["where.exe 'gh'"]);
    expect(found[0]?.status).toBe('ok');
  });

  it('★ POSIX 的 bin 探测照旧 command -v', async () => {
    const fake = createFakeShell((call) =>
      call.command.startsWith('command -v ') ? { exitCode: 0, stdout: '/opt/workbench/bin/gh\n' } : { exitCode: 1 },
    );

    const found = await probeUnits({
      seam: seamFor(fake.shell),
      runtimeCommands: RUNTIMES,
      units: [{ unit: 'u', needs: [binNeedOf('gh')] }],
      force: true,
      platform: 'linux',
      managedBinDirs: MANAGED,
    });

    expect(fake.commands()).toEqual(["command -v 'gh'"]);
    expect(found[0]?.status).toBe('ok');
  });

  it('★ 隔离 opencli 的路径带空格 → list --catalog 里整段带引号', async () => {
    seedSite('demo');
    const command = 'C:\\Users\\John Smith\\.dsh\\workbench\\opencli\\bin\\opencli.cmd';
    const fake = createFakeShell((call) =>
      call.command === `'${command}' list --catalog -f json` ? { exitCode: 0, ...listOf(['issues']) } : { exitCode: 1 },
    );

    const found = await probeUnits({
      seam: seamFor(fake.shell),
      runtimeCommands: { 'fake-runtime': command },
      units: [{ unit: 'u', needs: [extensionNeedOf('demo', { commands: ['issues'] })] }],
      force: true,
      platform: 'win32',
    });

    expect(fake.commands()[0]).toBe(`'${command}' list --catalog -f json`);
    expect(found[0]?.status).toBe('ok');
  });

  it('★ 探测缓存按平台分开：先 win32 后 linux 不串味', async () => {
    const commands: string[] = [];
    const fake = createFakeShell((call) => {
      commands.push(call.command);
      return call.command.startsWith('where.exe ') || call.command.startsWith('command -v ')
        ? { exitCode: 0, stdout: 'x\n' }
        : {};
    });
    const units = [{ unit: 'u', needs: [binNeedOf('gh')] }];

    await probeUnits({ seam: seamFor(fake.shell), runtimeCommands: RUNTIMES, units, platform: 'win32' });
    await probeUnits({ seam: seamFor(fake.shell), runtimeCommands: RUNTIMES, units, platform: 'linux' });

    expect(commands).toEqual(["where.exe 'gh'", "command -v 'gh'"]);
  });
});

function catalogFileOf(entries: readonly unknown[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'wb-catalog-'));
  const file = join(dir, 'cli-manifest.json');
  writeFileSync(file, JSON.stringify(entries));
  return file;
}

describe('probeUnits：builtin 来源', () => {
  it('站点在 opencli 清单里 → 不看已装插件，need ok', async () => {
    const { capability } = await probeOne(
      [extensionNeedOf('zhihu', { runtime: 'opencli', commands: ['hot'], sources: [{ kind: 'builtin' }] })],
      [{ stdout: JSON.stringify([]) }],
      {
        context: {
          env: { DSH_WB_OPENCLI_CATALOG: catalogFileOf([{ site: 'zhihu', name: 'hot' }]) },
          platform: 'linux',
        },
      },
    );
    expect(capability.status).toBe('ok');
    expect(stateOf(capability, 'extension', 'zhihu')).toMatchObject({ status: 'ok' });
  });

  it('清单里没有这个站点 → missing，不是「缺安装方式」', async () => {
    const { capability } = await probeOne(
      [extensionNeedOf('weibo', { runtime: 'opencli', commands: ['hot'], sources: [{ kind: 'builtin' }] })],
      [{ stdout: JSON.stringify([]) }],
      {
        context: {
          env: { DSH_WB_OPENCLI_CATALOG: catalogFileOf([{ site: 'zhihu', name: 'hot' }]) },
          platform: 'linux',
        },
      },
    );
    const state = stateOf(capability, 'extension', 'weibo');
    expect(state?.status).toBe('missing');
    expect(state?.provision).toBe('ready');
    expect(state?.detail).toContain('清单里没有');
  });
});
