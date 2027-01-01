import { afterEach, describe, expect, it } from 'vitest';
import { PLUGIN_ID } from '@dsh-workbench/shared/host-internal/plugin';
import { RELEASE_PACKAGES } from '@dsh-workbench/shared/host-internal/supply';
import { createFakeShell, type ShellCall, type ShellReply } from '@dsh-workbench/shared/testing';
import { createSeam } from '@dsh-workbench/shared/host-internal/seam';
import { createReleasePort, isNewerVersion, parseLedgerVersion } from '../release-port.js';

const release = createReleasePort({
  prefix: '/tmp/wb-release-prefix',
  head: async (url) => (url === '' ? 'missing' : 'ready'),
});
const { latestVersion, missingReleaseParts, probeRelease } = release;
const resetReleaseCache = release.reset;

afterEach(() => {
  resetReleaseCache();
});

const PKG = 'opencli-plugin-demo';
const REGISTRY = 'https://npm.example.com/team/repo';

function releaseShell(replies: {
  ledger?: ShellReply;
  view?: ShellReply;
  seen?: string[];
  tarball?: ShellReply;
}) {
  const fake = createFakeShell((call: ShellCall): ShellReply => {
    replies.seen?.push(call.command);
    if (call.command.includes('npm ls')) return replies.ledger ?? { exitCode: 1, stdout: '{}' };
    if (call.command.includes('dist.tarball')) {
      return replies.tarball ?? { stdout: 'https://npm.example.com/pkg.tgz\n' };
    }
    if (call.command.includes('npm view')) return replies.view ?? { stdout: '' };
    return { stdout: '[]' };
  });
  return { ...fake, seam: createSeam({ shell: fake.shell, runtimeRoot: '/tmp/wb-seam-test' }) };
}

const ledgerWith = (version: string): ShellReply => ({
  stdout: JSON.stringify({ dependencies: { [PKG]: { version } } }),
});

describe('parseLedgerVersion（读我们隔离 prefix 的 npm 账本，不翻插件目录）', () => {
  it('账本里有这个包 → 版本', () => {
    expect(parseLedgerVersion(ledgerWith('1.0.39').stdout ?? '', PKG)).toBe('1.0.39');
  });

  it('账本里没有它 / 读不懂 → undefined（= 这份不是我们装的，没有信号）', () => {
    expect(parseLedgerVersion(JSON.stringify({ dependencies: {} }), PKG)).toBeUndefined();
    expect(parseLedgerVersion('{},', PKG)).toBeUndefined();
    expect(parseLedgerVersion(JSON.stringify({ dependencies: { [PKG]: {} } }), PKG)).toBeUndefined();
    expect(parseLedgerVersion(JSON.stringify({ dependencies: { [PKG]: { version: 'latest' } } }), PKG)).toBeUndefined();
  });
});

describe('isNewerVersion', () => {
  it('按数字段比：1.0.40 > 1.0.39，1.0.10 > 1.0.9', () => {
    expect(isNewerVersion('1.0.40', '1.0.39')).toBe(true);
    expect(isNewerVersion('1.0.10', '1.0.9')).toBe(true);
    expect(isNewerVersion('2.0.0', '1.9.9')).toBe(true);
  });

  it('相等 → 没有更新', () => {
    expect(isNewerVersion('1.0.39', '1.0.39')).toBe(false);
  });

  it('预发布也按 SemVer 的先后比：1.0.40-beta.1 > 1.0.39', () => {
    expect(isNewerVersion('1.0.40-beta.1', '1.0.39')).toBe(true);
  });

  it('同号的正式版高于预发布：1.0.0 > 1.0.0-beta.0', () => {
    expect(isNewerVersion('1.0.0', '1.0.0-beta.0')).toBe(true);
  });
});

describe('latestVersion（问源）', () => {
  it('问到就用', async () => {
    const fake = releaseShell({ view: { stdout: '1.0.40\n' } });
    expect(await latestVersion({ seam: fake.seam, name: PKG, registry: REGISTRY })).toBe('1.0.40');
    expect(fake.calls[0]?.command).toContain(`--registry '${REGISTRY}'`);
    expect(fake.calls[0]?.command).not.toContain('--cache');
  });

  it('输出不是版本号 / 退出码非 0 → undefined（没有信号，不是错误）', async () => {
    const noisy = releaseShell({ view: { stdout: 'not-a-version\n' } });
    expect(await latestVersion({ seam: noisy.seam, name: PKG, registry: REGISTRY })).toBeUndefined();

    const failed = releaseShell({ view: { exitCode: 1, stdout: '1.0.40' } });
    expect(await latestVersion({ seam: failed.seam, name: PKG, registry: REGISTRY })).toBeUndefined();
  });

  it('没选中任何通道：源上只有预发布不算候选', async () => {
    const fake = releaseShell({ view: { stdout: '1.0.0-beta.0\n' } });
    expect(await latestVersion({ seam: fake.seam, name: PKG, registry: REGISTRY })).toBeUndefined();
  });

  it('★ 选中 rc 通道：问整张版本表，beta 不参与，取最高的 rc', async () => {
    const fake = createFakeShell((call: ShellCall): ShellReply =>
      call.command.includes('npm view')
        ? { stdout: JSON.stringify(['1.0.39', '1.0.40', '1.0.41-beta.2', '1.0.41-rc.1']) }
        : { stdout: '' },
    );
    const seam = createSeam({ shell: fake.shell, runtimeRoot: '/tmp/wb-seam-test' });

    expect(
      await latestVersion({ seam, name: PKG, registry: REGISTRY, prereleaseChannels: ['rc'] }),
    ).toBe('1.0.41-rc.1');
    expect(fake.calls[0]?.command).toContain('versions --json');
  });

  it('★ 只开 rc 通道，源上预发布只有 beta：beta 不算新版', async () => {
    const fake = createFakeShell((call: ShellCall): ShellReply =>
      call.command.includes('npm view')
        ? { stdout: JSON.stringify(['1.0.39', '1.0.40', '1.0.41-beta.2']) }
        : { stdout: '' },
    );
    const seam = createSeam({ shell: fake.shell, runtimeRoot: '/tmp/wb-seam-test' });

    expect(
      await latestVersion({ seam, name: PKG, registry: REGISTRY, prereleaseChannels: ['rc'] }),
    ).toBe('1.0.40');
  });

  it('默认只问 latest：不会因为源上有预发布就提示更新', async () => {
    const fake = createFakeShell((call: ShellCall): ShellReply =>
      call.command.includes('npm view')
        ? { stdout: call.command.includes('versions --json') ? JSON.stringify(['1.0.41-beta.1']) : '1.0.40\n' }
        : { stdout: '' },
    );
    const seam = createSeam({ shell: fake.shell, runtimeRoot: '/tmp/wb-seam-test' });

    expect(await latestVersion({ seam, name: PKG, registry: REGISTRY })).toBe('1.0.40');
    expect(fake.calls[0]?.command).not.toContain('versions --json');
  });

  it('有 TTL 记忆：第二次不再问；force 会再问', async () => {
    const fake = releaseShell({ view: { stdout: '1.0.40' } });
    await latestVersion({ seam: fake.seam, name: PKG, registry: REGISTRY });
    const asked = fake.calls.length;
    await latestVersion({ seam: fake.seam, name: PKG, registry: REGISTRY });
    expect(fake.calls).toHaveLength(asked);

    await latestVersion({ seam: fake.seam, name: PKG, registry: REGISTRY, force: true });
    expect(fake.calls.length).toBeGreaterThan(asked);
  });

  it('问失败也记住（不会每次进面板都重敲），force 才重试', async () => {
    const fake = releaseShell({ view: { exitCode: 1 } });
    await latestVersion({ seam: fake.seam, name: PKG, registry: REGISTRY });
    await latestVersion({ seam: fake.seam, name: PKG, registry: REGISTRY });
    expect(fake.calls.map((call) => call.command)).toEqual([
      expect.stringContaining('npm view'),
      expect.stringContaining('view'),
    ]);
  });
});

describe('probeRelease', () => {
  it('版本来自我们隔离 prefix 的账本，最新版来自源 → 完整信号', async () => {
    const fake = releaseShell({ ledger: ledgerWith('1.0.39'), view: { stdout: '1.0.40' } });

    const release = await probeRelease({ seam: fake.seam, package: PKG, registry: REGISTRY });

    expect(release).toEqual({ installed: '1.0.39', latest: '1.0.40' });
  });

  it('★ 选中 rc 通道：探测到的最新版也可以是 rc', async () => {
    const fake = createFakeShell((call: ShellCall): ShellReply => {
      if (call.command.includes('npm ls')) return ledgerWith('1.0.39');
      if (call.command.includes('npm view')) return { stdout: JSON.stringify(['1.0.39', '1.0.40-rc.0']) };
      return { stdout: '' };
    });
    const seam = createSeam({ shell: fake.shell, runtimeRoot: '/tmp/wb-seam-test' });

    expect(
      await probeRelease({ seam, package: PKG, registry: REGISTRY, prereleaseChannels: ['rc'] }),
    ).toEqual({
      installed: '1.0.39',
      latest: '1.0.40-rc.0',
    });
  });

  it('不是我们装的那份（账本里没有）→ **没有信号**，连源都不问', async () => {
    const seen: string[] = [];
    const fake = releaseShell({ ledger: { exitCode: 1, stdout: '{}' }, view: { stdout: '1.0.40' }, seen });

    expect(await probeRelease({ seam: fake.seam, package: PKG, registry: REGISTRY })).toBeUndefined();
    expect(seen.filter((line) => line.includes('npm view'))).toHaveLength(0);
  });

  it('没声明源（机器没设那个环境变量）→ 只给"我们装的是哪版"，没有"最新"', async () => {
    const fake = releaseShell({ ledger: ledgerWith('1.0.39') });

    const release = await probeRelease({ seam: fake.seam, package: PKG });

    expect(release).toEqual({ installed: '1.0.39' });
  });

  it('包名是空的 → 什么都不问（连账本都不翻）', async () => {
    const fake = releaseShell({ ledger: ledgerWith('1.0.39') });

    expect(await probeRelease({ seam: fake.seam, package: '' })).toBeUndefined();
    expect(fake.calls).toHaveLength(0);
  });
});

  describe('missingReleaseParts（目标版本依赖闭包 + module-tools 铺齐）', () => {
    const VERSION = '0.2.1';
    const ROOT = PLUGIN_ID;
    const SHARED = '@dsh-workbench/shared';
    const TOOLS = '@dsh-workbench/module-tools';
    const PROFILE = '@dsh-workbench/adapter-profile';
    const HELLO = '@dsh-workbench/module-hello';
    const OPTIONAL = '@dsh-workbench/adapter-optional';
    const ADAPTERS = '@dsh-workbench/adapters-default';
    const PROBE = '@dsh-workbench/adapter-probe';
    const RUNTIME = '@dsh-workbench/adapter-runtime';
    const SUPPLY = '@dsh-workbench/adapter-supply';
    const CLOSURE = [ROOT, ADAPTERS, PROBE, RUNTIME, SUPPLY, SHARED].sort();
    const GRAPH: Readonly<Record<string, Readonly<Record<string, string>>>> = {
      [ROOT]: { [ADAPTERS]: VERSION, [SHARED]: VERSION },
      [ADAPTERS]: { [PROBE]: VERSION, [RUNTIME]: VERSION, [SUPPLY]: VERSION, [SHARED]: VERSION },
      [PROBE]: { [RUNTIME]: VERSION, [SUPPLY]: VERSION, [SHARED]: VERSION },
      [RUNTIME]: { [SHARED]: VERSION },
      [SUPPLY]: { [RUNTIME]: VERSION, [SHARED]: VERSION },
      [SHARED]: {},
    };

    function sourceShell(
      published: Readonly<Record<string, readonly string[]>>,
      meta: Readonly<Record<string, Readonly<Record<string, string>>>> = {},
    ) {
      const fake = createFakeShell((call: ShellCall): ShellReply => {
        const line = call.command;
        const spec = (/npm view (\S+)/.exec(line)?.[1] ?? '').replace(/^'|'$/g, '');
        const cut = spec.lastIndexOf('@');
        const name = cut <= 0 ? spec : spec.slice(0, cut);
        const asked = cut <= 0 ? '' : spec.slice(cut + 1);
        const known = published[name] ?? [];
        const hit = asked === '' ? known.at(-1) : known.includes(asked) ? asked : undefined;
        if (hit === undefined) return { exitCode: 1, stdout: '', stderr: 'npm error code E404' };
        if (line.includes('dependencies optionalDependencies')) {
          const deps = meta[name] ?? {};
          return { stdout: Object.keys(deps).length === 0 ? '' : JSON.stringify(deps) };
        }
        if (line.includes('dist.tarball')) return { stdout: `https://npm.example.com/${name}-${hit}.tgz\n` };
        return { stdout: `${hit}\n` };
      });
      return { ...fake, seam: createSeam({ shell: fake.shell, runtimeRoot: '/tmp/wb-seam-test' }) };
    }

    const allPublished = Object.fromEntries(
      [...CLOSURE, TOOLS, HELLO, PROFILE].map((name) => [name, [VERSION]]),
    );

    it('从目标版本 core 递归算出安装集；module-tools 只校验不安装，module-hello / adapter-profile 不参与', async () => {
      const fake = sourceShell(allPublished, GRAPH);

      const result = await missingReleaseParts({ seam: fake.seam, name: ROOT, registry: REGISTRY, version: VERSION });

      expect(result).toEqual({ packages: CLOSURE, missing: [], unconfirmed: [] });
      expect(result.packages).not.toContain(TOOLS);
      expect(result.packages).not.toContain(HELLO);
      expect(result.packages).not.toContain(PROFILE);
      expect(fake.commands().some((line) => line.includes(`${TOOLS}@${VERSION}`) && line.includes('dist.tarball'))).toBe(true);
      expect(fake.commands().some((line) => line.includes(HELLO))).toBe(false);
      expect(fake.commands().some((line) => line.includes(PROFILE))).toBe(false);
      expect(fake.commands().some((line) => line.includes('peerDependencies') || line.includes('devDependencies'))).toBe(false);
    });

    it('optionalDependencies 也递归；菱形与环终止且同版本去重', async () => {
      const cyclic = {
        ...GRAPH,
        [ROOT]: { ...GRAPH[ROOT], [OPTIONAL]: VERSION },
        [SHARED]: { [RUNTIME]: VERSION },
      };
      const published = { ...allPublished, [OPTIONAL]: [VERSION] };
      const fake = sourceShell(published, cyclic);

      const result = await missingReleaseParts({ seam: fake.seam, name: ROOT, registry: REGISTRY, version: VERSION });

      expect(result).toEqual({ packages: [...CLOSURE, OPTIONAL].sort(), missing: [], unconfirmed: [] });
    });

    it('范围外的依赖名不进入安装集，也不去探测', async () => {
      const extras = {
        ...GRAPH,
        [ROOT]: { ...GRAPH[ROOT], yaml: '^2.9.1', '@acme/plugin': '1.0.0' },
      };
      const fake = sourceShell(allPublished, extras);

      const result = await missingReleaseParts({ seam: fake.seam, name: ROOT, registry: REGISTRY, version: VERSION });

      expect(result).toEqual({ packages: CLOSURE, missing: [], unconfirmed: [] });
      expect(fake.commands().some((line) => line.includes('yaml') || line.includes('@acme/plugin'))).toBe(false);
    });

    it('某个依赖包目标版本还没铺到 → 记缺并点名；记住之后不再重问，force 才重问', async () => {
      const published = { ...allPublished, [RUNTIME]: ['0.2.0'] };
      const fake = sourceShell(published, GRAPH);

      expect(await missingReleaseParts({ seam: fake.seam, name: ROOT, registry: REGISTRY, version: VERSION })).toEqual({
        packages: CLOSURE,
        missing: [RUNTIME],
        unconfirmed: [],
      });
      const asked = fake.calls.length;
      expect(await missingReleaseParts({ seam: fake.seam, name: ROOT, registry: REGISTRY, version: VERSION })).toEqual({
        packages: CLOSURE,
        missing: [RUNTIME],
        unconfirmed: [],
      });
      expect(fake.calls).toHaveLength(asked);

      await missingReleaseParts({ seam: fake.seam, name: ROOT, registry: REGISTRY, version: VERSION, force: true });
      expect(fake.calls.length).toBeGreaterThan(asked);
    });

    it('module-tools 这一版还没铺到 → 记缺点名；module-hello 缺了不挡', async () => {
      const missingTools = sourceShell({ ...allPublished, [TOOLS]: ['0.2.0'] }, GRAPH);
      expect(await missingReleaseParts({ seam: missingTools.seam, name: ROOT, registry: REGISTRY, version: VERSION })).toEqual({
        packages: CLOSURE,
        missing: [TOOLS],
        unconfirmed: [],
      });

      const extraPublished = Object.fromEntries(CLOSURE.map((name) => [name, [VERSION]]));
      const withoutHello = sourceShell({ ...extraPublished, [TOOLS]: [VERSION] }, GRAPH);
      expect(await missingReleaseParts({ seam: withoutHello.seam, name: ROOT, registry: REGISTRY, version: VERSION, force: true })).toEqual({
        packages: CLOSURE,
        missing: [],
        unconfirmed: [],
      });
    });

    it('旧版本编译清单里的包都有（含 adapter-profile 空壳）时，这一版仍能判成就绪', async () => {
      expect(RELEASE_PACKAGES).toContain(PROFILE);
      const legacy = Object.fromEntries(RELEASE_PACKAGES.map((name) => [name, [VERSION]]));
      const fake = sourceShell(legacy, GRAPH);

      expect(await missingReleaseParts({ seam: fake.seam, name: ROOT, registry: REGISTRY, version: VERSION })).toEqual({
        packages: CLOSURE,
        missing: [],
        unconfirmed: [],
      });
    });

    it('旧版本编译清单逐包都铺到目标版本 → 老代码那一轮检查也能过', async () => {
      const legacy = Object.fromEntries(RELEASE_PACKAGES.map((name) => [name, [VERSION]]));
      const fake = sourceShell(legacy, GRAPH);

      for (const name of RELEASE_PACKAGES) {
        const result = await missingReleaseParts({ seam: fake.seam, name, registry: REGISTRY, version: VERSION });
        expect(result.missing).toEqual([]);
        expect(result.unconfirmed).toEqual([]);
      }
    });

    it('元数据或 tarball 没探通 → 未确认，不冒充缺包', async () => {
      const dead = createFakeShell(() => ({ exitCode: 1, stdout: '', stderr: 'ETIMEDOUT' }));
      const deadSeam = createSeam({ shell: dead.shell, runtimeRoot: '/tmp/wb-seam-test' });
      expect(await missingReleaseParts({ seam: deadSeam, name: ROOT, registry: REGISTRY, version: VERSION })).toEqual({
        packages: [ROOT],
        missing: [],
        unconfirmed: [ROOT, TOOLS],
      });

      const fake = sourceShell(allPublished, GRAPH);
      const flaky = createReleasePort({
        prefix: '/tmp/wb-release-prefix',
        head: async (url) => (url.includes(RUNTIME) ? 'unknown' : 'ready'),
      });
      expect(await flaky.missingReleaseParts({ seam: fake.seam, name: ROOT, registry: REGISTRY, version: VERSION })).toEqual({
        packages: CLOSURE,
        missing: [],
        unconfirmed: [RUNTIME],
      });
    });
  });
