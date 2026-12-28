import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OPENCLI_PIN } from '../foundation/opencli-identity.js';
import { opencliBuiltAt, toolchainDir, toolchainInstallStateOf } from '../index.js';

function seedProject(projectDir: string, version: string, main: boolean): void {
  const dir = join(projectDir, 'node_modules', '@jackwener', 'opencli');
  mkdirSync(join(dir, 'dist', 'src'), { recursive: true });
  writeFileSync(join(dir, 'package.json'), `${JSON.stringify({ name: '@jackwener/opencli', version })}\n`, 'utf8');
  if (main) writeFileSync(join(dir, 'dist', 'src', 'main.js'), '', 'utf8');
}

function seedCopy(root: string, version: string, main: boolean): void {
  seedProject(join(root, 'opencli', 'toolchain'), version, main);
}

const roots: string[] = [];

function homeOf(): string {
  const root = mkdtempSync(join(tmpdir(), 'opencli-ready-'));
  roots.push(root);
  vi.stubEnv('DSH_WORKBENCH_HOME', root);
  return root;
}

function stateOf() {
  return toolchainInstallStateOf(toolchainDir());
}

afterEach(() => {
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('toolchainInstallStateOf（隔离副本状态）', () => {
  it('副本不在 → 未就绪', () => {
    homeOf();
    const state = stateOf();
    expect(state.ready).toBe(false);
    expect(state.detail).toContain('不在');
  });

  it('pin 命中但缺少 dist/src/main.js → 未就绪，也不算对齐 pin', () => {
    const root = homeOf();
    seedCopy(root, OPENCLI_PIN, false);
    const state = stateOf();
    expect(state.ready).toBe(false);
    expect(state.detail).toContain('dist/src/main.js');
    expect(state.atPin).toBe(false);
    expect(toolchainInstallStateOf(join(root, 'opencli', 'toolchain')).atPin).toBe(false);
  });

  it('★★ 版本在支持的范围内（2.3.0）→ 就绪：能用就不拦，对齐 pin 是另一回事', () => {
    const root = homeOf();
    seedCopy(root, '2.3.0', true);
    const state = stateOf();
    expect(state.ready).toBe(true);
    expect(state.detail).toBe('2.3.0');
    expect(state.atPin).toBe(false);
  });

  it('★ 装的就是 pin → 对齐', () => {
    const root = homeOf();
    seedCopy(root, OPENCLI_PIN, true);
    expect(stateOf().atPin).toBe(true);
    expect(toolchainInstallStateOf(join(root, 'opencli', 'toolchain')).atPin).toBe(true);
  });

  it('版本出了范围（0.0.1）→ 未就绪，并说清范围与实装', () => {
    const root = homeOf();
    seedCopy(root, '0.0.1', true);
    const state = stateOf();
    expect(state.ready).toBe(false);
    expect(state.detail).toContain('0.0.1');
    expect(state.detail).toContain('>=2.2.0 <3.0.0');
  });

  it('★ 2.2.0 用户 adapter 模型在支持范围内 → 就绪', () => {
    const root = homeOf();
    seedCopy(root, '2.2.0', true);
    const state = stateOf();
    expect(state.ready).toBe(true);
    expect(state.detail).toBe('2.2.0');
  });

  it('★ 按项目目录判：暂存目录不用换环境就能自检', () => {
    const root = mkdtempSync(join(tmpdir(), 'opencli-staging-'));
    roots.push(root);
    const project = join(root, 'toolchain.staging-x');
    seedProject(project, OPENCLI_PIN, true);

    expect(toolchainInstallStateOf(project).ready).toBe(true);
    expect(toolchainInstallStateOf(project).detail).toBe(OPENCLI_PIN);
  });

  it('读 .ready.json 的装好时间；没有就返回 undefined', () => {
    const root = mkdtempSync(join(tmpdir(), 'opencli-marker-'));
    roots.push(root);
    const project = join(root, 'toolchain');

    expect(opencliBuiltAt(project)).toBeUndefined();
    mkdirSync(project, { recursive: true });
    writeFileSync(join(project, '.ready.json'), '{"pin":"1.8.8","at":"2026-11-13T00:00:00.000Z"}\n');
    expect(opencliBuiltAt(project)).toBe('2026-11-13T00:00:00.000Z');
  });

  it('清单、入口、版本都对 → 就绪', () => {
    const root = homeOf();
    seedCopy(root, OPENCLI_PIN, true);
    const state = stateOf();
    expect(state.ready).toBe(true);
    expect(state.detail).toBe(OPENCLI_PIN);
  });
});
