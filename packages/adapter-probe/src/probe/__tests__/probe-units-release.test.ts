import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createProbePort, type WorkbenchProbePort } from '../../index.js';
import { createFakeShell } from '@dsh-workbench/shared/testing';
import { type NeedProbeInput } from '@dsh-workbench/shared/host-internal/unit';
import { hostOsOf } from '@dsh-workbench/shared/host-internal/platform';
import { createSeam, type Seam } from '@dsh-workbench/shared/host-internal/seam';

function seamFor(shell: Parameters<typeof createSeam>[0]['shell']) {
  return createSeam({ shell, runtimeRoot: '/tmp/wb-seam-test' });
}

let probeUnits: WorkbenchProbePort['probeUnits'];

beforeEach(() => {
  probeUnits = createProbePort().probeUnits;
});

async function probeUnitCommands(options: {
  seam: Seam;
  runtimeCommands: Readonly<Record<string, string>>;
  unit: NeedProbeInput;
  force?: boolean;
  env?: Readonly<Record<string, string | undefined>>;
}) {
  const found = await probeUnits({
    seam: options.seam,
    runtimeCommands: options.runtimeCommands,
    units: [options.unit],
    force: options.force,
    ...(options.env === undefined
      ? {}
      : { context: { env: options.env, platform: hostOsOf() } }),
  });
  return found[0]!;
}

const homes: string[] = [];

afterEach(() => {
  vi.unstubAllEnvs();
  for (const home of homes.splice(0)) fs.rmSync(home, { recursive: true, force: true });
});

const PKG = 'opencli-plugin-demo';
const REGISTRY = 'https://npm.example.com/team/repo';
const ENV = 'DSH_WB_TEST_REGISTRY';

const shellWith = (installed: string, latest: string) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-probe-release-'));
  homes.push(home);
  vi.stubEnv('DSH_HOME', home);
  const dir = path.join(home, 'workbench', 'opencli', 'home', '.opencli', 'clis', 'demo');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'opencli-plugin.json'),
    JSON.stringify({ name: 'demo', version: installed }),
    'utf8',
  );
  return {
    home,
    fake: createFakeShell((call) => {
      if (call.command.endsWith(' list --catalog -f json')) {
        return { stdout: JSON.stringify([{ site: 'demo', name: 'issues' }]) };
      }
      if (call.command.includes('npm ls')) {
        return { stdout: JSON.stringify({ dependencies: { [PKG]: { version: installed } } }) };
      }
      return { stdout: latest };
    }),
  };
};

const unit = {
  unit: 'unit-newer',
  needs: [
    {
      kind: 'extension' as const,
      runtime: 'opencli',
      name: 'demo',
      commands: ['issues'],
      purpose: '测试',
      sources: [{ kind: 'npm' as const, package: PKG, registryEnv: ENV }],
    },
  ],
};

const demoState = (result: Awaited<ReturnType<typeof probeUnitCommands>>) =>
  result.needs.find((need) => need.kind === 'extension' && need.name === 'demo');

describe('版本信号（源上有新版本）', () => {
  it('命令齐、本地旧、源上新 → 结论仍是 ok（能用），版本差记在 installed/latest 上并给升级命令', async () => {
    const fake = shellWith('1.0.39', '1.0.40');

    const result = await probeUnitCommands({
      seam: seamFor(fake.fake.shell),
      runtimeCommands: { opencli: 'opencli' },
      unit,
      force: true,
      env: { DSH_HOME: fake.home, [ENV]: REGISTRY },
    });

    expect(result.status).toBe('outdated');
    const state = demoState(result);
    expect(state?.status).toBe('outdated');
    expect(state?.installed).toBe('1.0.39');
    expect(state?.latest).toBe('1.0.40');
    expect(state?.command).toContain('pnpm add --dir');
    expect(state?.command).toContain(process.platform === 'win32' ? '-ItemType Junction' : 'ln -s');
    expect(state?.detail).toContain('源上最新');
  });

  it('本地与源一致 → ok，不给升级命令', async () => {
    const fake = shellWith('1.0.40', '1.0.40');

    const result = await probeUnitCommands({
      seam: seamFor(fake.fake.shell),
      runtimeCommands: { opencli: 'opencli' },
      unit,
      force: true,
      env: { DSH_HOME: fake.home, [ENV]: REGISTRY },
    });

    expect(demoState(result)?.status).toBe('ok');
    expect(demoState(result)?.command).toBeUndefined();
  });

  it('没设源的环境变量 → 只有"我们装的是哪版"，**不谎报"有新版本"**', async () => {
    const fake = shellWith('1.0.39', '1.0.40');

    const result = await probeUnitCommands({
      seam: seamFor(fake.fake.shell),
      runtimeCommands: { opencli: 'opencli' },
      unit,
      force: true,
      env: { DSH_HOME: fake.home, [ENV]: '' },
    });

    expect(demoState(result)?.status).toBe('ok');
    expect(demoState(result)?.installed).toBe('1.0.39');
    expect(demoState(result)?.latest).toBeUndefined();
    expect(demoState(result)?.command).toBeUndefined();
  });
});
