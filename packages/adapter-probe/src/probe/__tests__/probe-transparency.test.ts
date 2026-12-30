import { describe, expect, it } from 'vitest';
import { createFakeShell, envNeedOf, extensionNeedOf, binNeedOf } from '@dsh-workbench/shared/testing';
import { createSeam } from '@dsh-workbench/shared/host-internal/seam';
import { createProbePort, extensionStateOf, type ProbeContext } from '../../index.js';

function seamFor(shell: Parameters<typeof createSeam>[0]['shell']) {
  return createSeam({ shell, runtimeRoot: '/tmp/wb-seam-test' });
}

const LINUX: ProbeContext = { env: {}, platform: 'linux' };
const RUNTIMES = { 'fake-runtime': 'opencli' } as const;

describe('依赖判定只读显式给出的 env 与 platform', () => {
  it('env 依赖按显式 env 判，不看进程环境', async () => {
    const fake = createFakeShell([]);
    const probeUnits = createProbePort().probeUnits;
    const result = await probeUnits({
      seam: seamFor(fake.shell),
      runtimeCommands: RUNTIMES,
      units: [{ unit: 'u', needs: [envNeedOf('DSH_WB_TRANSPARENT_TOKEN')] }],
      force: true,
      context: { env: { DSH_WB_TRANSPARENT_TOKEN: 'explicit' }, platform: 'linux' },
    });
    expect(result[0]?.needs[0]).toMatchObject({ status: 'ok' });
  });

  it('local 来源的变量只看显式 env', async () => {
    const fake = createFakeShell(() => ({ stdout: '[]' }));
    const probeUnits = createProbePort().probeUnits;
    const unit = {
      unit: 'u',
      needs: [
        extensionNeedOf('demo', { sources: [{ kind: 'local', env: 'DSH_WB_TRANSPARENT_LOCAL' }] }),
      ],
    };
    const ready = await probeUnits({
      seam: seamFor(fake.shell),
      runtimeCommands: RUNTIMES,
      units: [unit],
      force: true,
      context: { env: { DSH_WB_TRANSPARENT_LOCAL: '/opt/plugin' }, platform: 'linux' },
    });
    const missing = await probeUnits({
      seam: seamFor(fake.shell),
      runtimeCommands: RUNTIMES,
      units: [unit],
      force: true,
      context: { env: {}, platform: 'linux' },
    });
    expect(ready[0]?.needs[0]?.provision).toBe('ready');
    expect(missing[0]?.needs[0]?.provision).toBe('env-missing');
  });

  it('npm 来源的 registry 只看显式 env', async () => {
    const fake = createFakeShell([{ stdout: '[]' }]);
    const probeUnits = createProbePort().probeUnits;
    const result = await probeUnits({
      seam: seamFor(fake.shell),
      runtimeCommands: RUNTIMES,
      units: [
        {
          unit: 'u',
          needs: [
            extensionNeedOf('demo', {
              sources: [
                {
                  kind: 'npm',
                  package: 'opencli-plugin-demo',
                  registryEnv: 'DSH_WB_TRANSPARENT_REGISTRY',
                },
              ],
            }),
          ],
        },
      ],
      force: true,
      context: {
        env: { DSH_WB_TRANSPARENT_REGISTRY: 'https://explicit.example/team/' },
        platform: 'linux',
      },
    });
    expect(result[0]?.needs[0]?.command).toContain("https://explicit.example/team/");
  });

  it('bin 安装命令按显式 platform 判，不看当前进程平台', async () => {
    const fake = createFakeShell([{ exitCode: 1, stdout: '' }]);
    const probeUnits = createProbePort().probeUnits;
    const need = binNeedOf('gitops', {
      install: { kind: 'command', line: 'brew install acme/tap/gitops', platforms: ['win32'] },
    });
    const onWindows = await probeUnits({
      seam: seamFor(fake.shell),
      runtimeCommands: RUNTIMES,
      units: [{ unit: 'u', needs: [need] }],
      force: true,
      context: { env: {}, platform: 'win32' },
    });
    const onLinux = await probeUnits({
      seam: seamFor(fake.shell),
      runtimeCommands: RUNTIMES,
      units: [{ unit: 'u', needs: [need] }],
      force: true,
      context: LINUX,
    });
    expect(onWindows[0]?.needs[0]?.command).toBe('brew install acme/tap/gitops');
    expect(onLinux[0]?.needs[0]?.command).toBeUndefined();
  });

  it('缓存按显式上下文分开：换了 env 不命中旧结论', async () => {
    const fake = createFakeShell(() => ({ stdout: '[]' }));
    const probeUnits = createProbePort().probeUnits;
    const unit = {
      unit: 'u',
      needs: [
        extensionNeedOf('demo', { sources: [{ kind: 'local', env: 'DSH_WB_TRANSPARENT_CACHE' }] }),
      ],
    };
    const first = await probeUnits({
      seam: seamFor(fake.shell),
      runtimeCommands: RUNTIMES,
      units: [unit],
      context: { env: { DSH_WB_TRANSPARENT_CACHE: '/opt/plugin' }, platform: 'linux' },
    });
    const second = await probeUnits({
      seam: seamFor(fake.shell),
      runtimeCommands: RUNTIMES,
      units: [unit],
      context: { env: {}, platform: 'linux' },
    });
    expect(first[0]?.needs[0]?.provision).toBe('ready');
    expect(second[0]?.needs[0]?.provision).toBe('env-missing');
  });

  it('extensionStateOf 的来源解析与安装命令用显式上下文', () => {
    const need = extensionNeedOf('demo', {
      sources: [{ kind: 'local', env: 'DSH_WB_TRANSPARENT_LOCAL' }],
    });
    const state = extensionStateOf({
      need,
      command: 'opencli',
      sources: need.sources ?? [],
      context: { env: { DSH_WB_TRANSPARENT_LOCAL: '/opt/plugin' }, platform: 'win32' },
    });
    expect(state.provision).toBe('ready');
    expect(state.command).toContain('New-Item -ItemType Junction');
    expect(state.command).not.toContain('ln -s');
  });
});
