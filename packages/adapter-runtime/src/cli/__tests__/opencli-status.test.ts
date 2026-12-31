import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cmdNameOf } from '@dsh-workbench/shared/host-internal/platform';
import { OPENCLI_PIN } from '../../foundation/opencli-identity.js';
import { opencliRuntimeOf, toolchainInstallStateOf } from '../opencli-status.js';
import { sessionDialectOf } from '../opencli-session.js';

const roots: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wb-opencli-status-'));
  roots.push(dir);
  const emptyBin = join(dir, 'empty-bin');
  mkdirSync(emptyBin, { recursive: true });
  vi.stubEnv('PATH', emptyBin);
  vi.stubEnv('DSH_WORKBENCH_HOME', dir);
  return dir;
}

function seedPackage(projectDir: string, version: string, entry: boolean): string {
  const dir = join(projectDir, 'node_modules', '@jackwener', 'opencli');
  mkdirSync(join(dir, 'dist', 'src'), { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: '@jackwener/opencli', version }), 'utf8');
  if (entry) writeFileSync(join(dir, 'dist', 'src', 'main.js'), '', 'utf8');
  return dir;
}

function seedToolchain(root: string, version: string, entry: boolean): string {
  return seedPackage(join(root, 'opencli', 'toolchain'), version, entry);
}

function seedIsolatedBin(root: string): string {
  const bin = join(root, 'opencli', 'bin', process.platform === 'win32' ? 'opencli.cmd' : 'opencli');
  mkdirSync(join(bin, '..'), { recursive: true });
  writeFileSync(bin, '', 'utf8');
  return bin;
}

function writeChannel(root: string, version: string): void {
  const dir = join(root, 'opencli', 'home', '.opencli', 'clis', 'workbench');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'opencli-plugin.json'), JSON.stringify({ name: 'workbench', version }), 'utf8');
}

const ctx = { get: () => undefined } as never;

afterEach(() => {
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('toolchainInstallStateOf', () => {
  it('pin 命中、入口在、版本在区间 → 已安装，atPin 为真', () => {
    const root = tempDir();
    seedToolchain(root, OPENCLI_PIN, true);

    const state = toolchainInstallStateOf(join(root, 'opencli', 'toolchain'));

    expect(state.version).toBe(OPENCLI_PIN);
    expect(state.entry).toBe(true);
    expect(state.ready).toBe(true);
    expect(state.atPin).toBe(true);
  });

  it('★ pin 命中但缺 dist/src/main.js → 未安装，也不在对齐 pin 上', () => {
    const root = tempDir();
    seedToolchain(root, OPENCLI_PIN, false);

    const state = toolchainInstallStateOf(join(root, 'opencli', 'toolchain'));

    expect(state.version).toBe(OPENCLI_PIN);
    expect(state.entry).toBe(false);
    expect(state.ready).toBe(false);
    expect(state.atPin).toBe(false);
    expect(state.detail).toContain('dist/src/main.js');
  });

  it('★ 版本超出支持区间 → 未就绪，点出实装版本与区间', () => {
    const root = tempDir();
    seedToolchain(root, '3.0.0', true);

    const state = toolchainInstallStateOf(join(root, 'opencli', 'toolchain'));

    expect(state.ready).toBe(false);
    expect(state.atPin).toBe(false);
    expect(state.detail).toContain('3.0.0');
    expect(state.detail).toContain('>=2.2.0 <3.0.0');
  });

  it('区间内的别的版本可用但不在 pin 上', () => {
    const root = tempDir();
    seedToolchain(root, '2.3.0', true);

    const state = toolchainInstallStateOf(join(root, 'opencli', 'toolchain'));

    expect(state.ready).toBe(true);
    expect(state.atPin).toBe(false);
    expect(state.detail).toBe('2.3.0');
  });

  it('副本不在 → 未就绪且说明不在', () => {
    const root = tempDir();
    const state = toolchainInstallStateOf(join(root, 'opencli', 'toolchain'));

    expect(state.ready).toBe(false);
    expect(state.detail.trim()).not.toBe('');
  });
});

describe('opencliRuntimeOf', () => {
  it('隔离副本：命令源记 isolated，版本报告与副本状态同源', () => {
    const root = tempDir();
    const bin = seedIsolatedBin(root);
    seedToolchain(root, OPENCLI_PIN, true);
    writeChannel(root, '0.3.0');

    const runtime = opencliRuntimeOf(ctx);

    expect(runtime.command).toBe(bin);
    expect(runtime.source).toBe('isolated');
    expect(runtime.copy.atPin).toBe(true);
    expect(runtime.report.cli).toBe(OPENCLI_PIN);
    expect(runtime.report.channel).toBe('0.3.0');
    expect(runtime.report.compatible).toBe(true);
    expect(runtime.handshake.ok).toBe(true);
    expect(runtime.handshake.text).toContain(OPENCLI_PIN);
    expect(runtime.handshake.note).toBeUndefined();
  });

  it('★ env 覆盖的命令版本进版本报告，不固定读隔离副本', () => {
    const root = tempDir();
    seedIsolatedBin(root);
    seedToolchain(root, OPENCLI_PIN, true);
    const otherRoot = mkdtempSync(join(tmpdir(), 'wb-opencli-other-'));
    roots.push(otherRoot);
    const other = join(otherRoot, 'node_modules', '@jackwener', 'opencli');
    mkdirSync(join(other, 'dist', 'src'), { recursive: true });
    writeFileSync(join(other, 'package.json'), JSON.stringify({ name: '@jackwener/opencli', version: '2.4.0' }), 'utf8');
    const command = join(other, 'dist', 'src', 'main.js');
    writeFileSync(command, '', 'utf8');
    vi.stubEnv('DSH_WORKBENCH_OPENCLI', command);

    const runtime = opencliRuntimeOf(ctx);

    expect(runtime.source).toBe('env');
    expect(runtime.command).toBe(command);
    expect(runtime.report.cli).toBe('2.4.0');
    expect(runtime.handshake.ok).toBe(true);
  });

  it('★ env 覆盖到 1.x 时方言按解析到的命令版本，不看隔离副本', () => {
    const root = tempDir();
    seedIsolatedBin(root);
    seedToolchain(root, OPENCLI_PIN, true);
    const otherRoot = mkdtempSync(join(tmpdir(), 'wb-opencli-dialect-'));
    roots.push(otherRoot);
    const other = join(otherRoot, 'node_modules', '@jackwener', 'opencli');
    mkdirSync(join(other, 'dist', 'src'), { recursive: true });
    writeFileSync(join(other, 'package.json'), JSON.stringify({ name: '@jackwener/opencli', version: '1.8.0' }), 'utf8');
    const command = join(other, 'dist', 'src', 'main.js');
    writeFileSync(command, '', 'utf8');
    vi.stubEnv('DSH_WORKBENCH_OPENCLI', command);

    expect(opencliRuntimeOf(ctx).report.cli).toBe('1.8.0');
    expect(sessionDialectOf(opencliRuntimeOf(ctx).report.cli)).toBe('positional');
  });

  it('★ 没有 env、隔离入口也不在 → 退 PATH，照实报来源', () => {
    const root = tempDir();
    seedToolchain(root, OPENCLI_PIN, true);

    const runtime = opencliRuntimeOf(ctx);

    expect(runtime.command).toBe('opencli');
    expect(runtime.source).toBe('path');
    expect(runtime.isolated).toBe(
      join(root, 'opencli', 'bin', process.platform === 'win32' ? 'opencli.cmd' : 'opencli'),
    );
  });

  it('env 为空串等于没设，退回隔离或 PATH', () => {
    tempDir();
    vi.stubEnv('DSH_WORKBENCH_OPENCLI', '');

    expect(opencliRuntimeOf(ctx).source).toBe('path');
  });

  it('★ 通道版本从 clis/workbench 读；版本超范围时握手不通过并给说明', () => {
    const root = tempDir();
    seedIsolatedBin(root);
    seedToolchain(root, '3.0.0', true);
    writeChannel(root, '0.4.0');

    const runtime = opencliRuntimeOf(ctx);

    expect(runtime.report.cli).toBe('3.0.0');
    expect(runtime.report.channel).toBe('0.4.0');
    expect(runtime.report.compatible).toBe(false);
    expect(runtime.handshake.ok).toBe(false);
    expect(runtime.handshake.text).toContain('3.0.0');
    expect(runtime.handshake.note?.zh).toContain('>=2.2.0 <3.0.0');
  });

  it('隔离副本没装 → 握手不通过，话说还没有', () => {
    tempDir();

    const runtime = opencliRuntimeOf(ctx);

    expect(runtime.report.cli).toBeUndefined();
    expect(runtime.handshake.ok).toBe(false);
    expect(runtime.handshake.text.trim()).not.toBe('');
    expect(runtime.handshake.note).toBeDefined();
  });

  it('★ pin 命中但缺入口 → 副本未就绪，握手不通过，不把版本当可用', () => {
    const root = tempDir();
    seedToolchain(root, OPENCLI_PIN, false);

    const runtime = opencliRuntimeOf(ctx);

    expect(runtime.copy.ready).toBe(false);
    expect(runtime.report.cli).toBeUndefined();
    expect(runtime.handshake.ok).toBe(false);
  });

  it('★ PATH 解析到的 opencli 版本进版本报告，不拿隔离副本顶替', () => {
    const root = tempDir();
    seedToolchain(root, OPENCLI_PIN, true);
    const pkg = join(root, 'path-opencli', 'node_modules', '@jackwener', 'opencli');
    mkdirSync(join(pkg, 'dist', 'src'), { recursive: true });
    writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: '@jackwener/opencli', version: '2.4.0' }), 'utf8');
    const binDir = join(pkg, 'dist', 'src');
    writeFileSync(join(binDir, cmdNameOf('opencli')), '', 'utf8');
    vi.stubEnv('PATH', binDir);

    const runtime = opencliRuntimeOf(ctx);

    expect(runtime.source).toBe('path');
    expect(runtime.report.cli).toBe('2.4.0');
    expect(runtime.handshake.ok).toBe(true);
  });
});

describe('损坏与无版本副本、PATH 空目录', () => {
  it('副本 package.json 坏了、入口在也照样报未就绪并回退版本占位', () => {
    const root = tempDir();
    const dir = join(root, 'opencli', 'toolchain', 'node_modules', '@jackwener', 'opencli');
    mkdirSync(join(dir, 'dist', 'src'), { recursive: true });
    writeFileSync(join(dir, 'package.json'), '{', 'utf8');
    writeFileSync(join(dir, 'dist', 'src', 'main.js'), '', 'utf8');
    const state = toolchainInstallStateOf(join(root, 'opencli', 'toolchain'));
    expect(state.ready).toBe(false);
    expect(state.entry).toBe(true);
    expect(state.detail).toContain('读不到的版本');
  });

  it('PATH 里夹空段与不存在的命令目录时继续找版本', () => {
    const root = tempDir();
    const bin = join(root, 'empty-bin');
    vi.stubEnv('PATH', `:${bin}:${join(root, 'missing-bin')}`);
    const runtime = opencliRuntimeOf(ctx);
    expect(runtime.source).toBe('path');
    expect(runtime.report.cli).toBeUndefined();
  });
});
