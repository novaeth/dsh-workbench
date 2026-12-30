import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cmdNameOf } from '@dsh-workbench/shared/host-internal/platform';
import { OPENCLI_PIN } from '../../foundation/opencli-identity.js';
import { afterEach, describe, expect, it, vi } from 'vitest';

const roots: string[] = [];

function tempHome(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wb-report-'));
  roots.push(dir);
  const emptyBin = join(dir, 'empty-bin');
  mkdirSync(emptyBin, { recursive: true });
  vi.stubEnv('PATH', emptyBin);
  return dir;
}

function writeJson(file: string, value: unknown): void {
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, JSON.stringify(value));
}

function writeEntry(home: string): void {
  const file = join(
    home,
    'workbench',
    'opencli',
    'toolchain',
    'node_modules',
    '@jackwener',
    'opencli',
    'dist',
    'src',
    'main.js',
  );
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, '', 'utf8');
}

function writeBin(home: string): void {
  const file = join(home, 'workbench', 'opencli', 'bin', cmdNameOf('opencli'));
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, '', 'utf8');
}

async function load() {
  vi.resetModules();
  return import('../opencli-status.js');
}

afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('opencli 版本握手', () => {
  it('钉的版本与盘上一致才算握手通过', async () => {
    const home = tempHome();
    vi.stubEnv('DSH_HOME', home);
    const root = join(home, 'workbench', 'opencli');
    writeJson(join(root, 'toolchain', 'node_modules', '@jackwener', 'opencli', 'package.json'), {
      name: '@jackwener/opencli',
      version: OPENCLI_PIN,
    });
    writeEntry(home);
    writeBin(home);
    writeJson(join(root, 'home', '.opencli', 'clis', 'workbench', 'opencli-plugin.json'), {
      name: 'workbench',
      version: '0.2.0',
    });

    const { opencliRuntimeOf } = await load();
    const runtime = opencliRuntimeOf();
    const report = runtime.report;

    expect(report.pin).toBe(OPENCLI_PIN);
    expect(report.cli).toBe(OPENCLI_PIN);
    expect(report.channel).toBe('0.2.0');
    expect(report.compatible).toBe(true);
    expect(runtime.handshake.ok).toBe(true);
    expect(runtime.handshake.text).toContain(OPENCLI_PIN);
  });

  it('★★ 盘上是范围内的别的版本（2.3.0）：握手照样通过', async () => {
    const home = tempHome();
    vi.stubEnv('DSH_HOME', home);
    const root = join(home, 'workbench', 'opencli');
    writeJson(join(root, 'toolchain', 'node_modules', '@jackwener', 'opencli', 'package.json'), {
      version: '2.3.0',
    });
    writeEntry(home);
    writeBin(home);

    const { opencliRuntimeOf } = await load();
    const runtime = opencliRuntimeOf();
    const report = runtime.report;

    expect(report.cli).toBe('2.3.0');
    expect(runtime.handshake.ok).toBe(true);
    expect(runtime.handshake.text).toContain('2.3.0');
  });

  it('★ 盘上出了范围（3.0.0）：握手不通过，话里点出范围与实装', async () => {
    const home = tempHome();
    vi.stubEnv('DSH_HOME', home);
    const root = join(home, 'workbench', 'opencli');
    writeJson(join(root, 'toolchain', 'node_modules', '@jackwener', 'opencli', 'package.json'), {
      version: '3.0.0',
    });
    writeEntry(home);
    writeBin(home);

    const { opencliRuntimeOf } = await load();
    const runtime = opencliRuntimeOf();

    expect(runtime.handshake.ok).toBe(false);
    expect(runtime.handshake.text).toContain('3.0.0');
    expect(runtime.handshake.text).toContain('>=2.2.0 <3.0.0');
  });

  it('★ 盘上是 1.8.8：低于 2.2.0 支持范围，握手不通过', async () => {
    const home = tempHome();
    vi.stubEnv('DSH_HOME', home);
    const root = join(home, 'workbench', 'opencli');
    writeJson(join(root, 'toolchain', 'node_modules', '@jackwener', 'opencli', 'package.json'), {
      version: '1.8.8',
    });
    writeEntry(home);
    writeBin(home);

    const { opencliRuntimeOf } = await load();
    const runtime = opencliRuntimeOf();
    const report = runtime.report;

    expect(report.cli).toBe('1.8.8');
    expect(report.range).toBe('>=2.2.0 <3.0.0');
    expect(report.compatible).toBe(false);
    expect(runtime.handshake.ok).toBe(false);
  });

  it('灰度：DSH_WB_OPENCLI_PIN 一设，钉的版本跟着走', async () => {
    const home = tempHome();
    vi.stubEnv('DSH_HOME', home);
    vi.stubEnv('DSH_WB_OPENCLI_PIN', '3.0.0');
    const root = join(home, 'workbench', 'opencli');
    writeJson(join(root, 'toolchain', 'node_modules', '@jackwener', 'opencli', 'package.json'), {
      version: '3.0.0',
    });
    writeEntry(home);
    writeBin(home);

    const { opencliRuntimeOf } = await load();
    const runtime = opencliRuntimeOf();
    const report = runtime.report;

    expect(report.pin).toBe('3.0.0');
    expect(runtime.copy.ready).toBe(false);
    expect(runtime.copy.atPin).toBe(false);
    expect(report.compatible).toBe(false);
    expect(runtime.handshake.ok).toBe(false);
  });

  it('隔离运行时没装：握手不通过，话说「还没有」', async () => {
    const home = tempHome();
    vi.stubEnv('DSH_HOME', home);

    const { opencliRuntimeOf } = await load();
    const runtime = opencliRuntimeOf();
    const report = runtime.report;

    expect(report.cli).toBeUndefined();
    expect(runtime.handshake.ok).toBe(false);
    expect(runtime.handshake.text).toContain('还没有');
  });
});

describe('扩展的旧 peer 声明不再进握手', () => {
  function seed(home: string, peer: string): void {
    const root = join(home, 'workbench', 'opencli');
    writeJson(join(root, 'toolchain', 'node_modules', '@jackwener', 'opencli', 'package.json'), {
      name: '@jackwener/opencli',
      version: OPENCLI_PIN,
    });
    writeEntry(home);
    writeBin(home);
    writeJson(join(root, 'plugins-npm', 'node_modules', 'opencli-plugin-demo', 'package.json'), {
      name: 'opencli-plugin-demo',
      version: '1.0.0',
      peerDependencies: { '@jackwener/opencli': peer },
    });
  }

  it('★ 扩展声明了不兼容的 peer 也不阻断握手', async () => {
    const home = tempHome();
    vi.stubEnv('DSH_HOME', home);
    seed(home, '>=3.0.0');

    const { opencliRuntimeOf } = await load();
    const runtime = opencliRuntimeOf();

    expect(runtime.handshake.ok).toBe(true);
  });
});

describe('用户 adapter 路径', () => {
  it('★ 通道版本从 clis/workbench 读；扩展的旧 peer 范围不再进握手', async () => {
    const home = tempHome();
    vi.stubEnv('DSH_HOME', home);
    const root = join(home, 'workbench', 'opencli');
    writeJson(join(root, 'toolchain', 'node_modules', '@jackwener', 'opencli', 'package.json'), {
      version: '2.2.0',
    });
    writeEntry(home);
    writeBin(home);
    writeJson(join(root, 'home', '.opencli', 'clis', 'workbench', 'opencli-plugin.json'), {
      name: 'workbench',
      version: '0.3.0',
    });
    writeJson(join(root, 'plugins-npm', 'node_modules', 'opencli-plugin-workbench', 'opencli-plugin.json'), {
      name: 'workbench',
      version: '0.2.0',
    });
    writeJson(join(root, 'plugins-npm', 'node_modules', 'opencli-plugin-demo', 'package.json'), {
      name: 'opencli-plugin-demo',
      version: '1.0.0',
      peerDependencies: { '@jackwener/opencli': '>=3.0.0' },
    });

    const { opencliRuntimeOf } = await load();
    const runtime = opencliRuntimeOf();
    const report = runtime.report;

    expect(report.channel).toBe('0.3.0');
  });
});
