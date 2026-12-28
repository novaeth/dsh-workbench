import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('../../../../../../../', import.meta.url));
const coreDir = join(repoRoot, 'packages', 'core');
const sharedDir = join(repoRoot, 'packages', 'shared');
const seedScript = join(coreDir, 'scripts', 'seed-workshop.sh');
const runnerScript = join(coreDir, 'scripts', 'seed-workshop-runner.mjs');
const bashAvailable = process.platform !== 'win32' && spawnSync('bash', ['-c', 'true']).status === 0;
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function tempRoot(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'wb-seed-entry-')));
  roots.push(root);
  return root;
}

interface Fixture {
  readonly root: string;
  readonly script: string;
  readonly runner: string;
  readonly env: NodeJS.ProcessEnv;
  readonly marker: string;
}

function fixture(): Fixture {
  const root = tempRoot();
  const pkg = join(root, 'pkg');
  const scripts = join(pkg, 'scripts');
  mkdirSync(scripts, { recursive: true });
  copyFileSync(seedScript, join(scripts, 'seed-workshop.sh'));
  copyFileSync(runnerScript, join(scripts, 'seed-workshop-runner.mjs'));
  writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: '@dsh-workbench/core', version: '0.2.0' }), 'utf8');
  mkdirSync(join(pkg, 'node_modules', '@dsh-workbench'), { recursive: true });
  symlinkSync(sharedDir, join(pkg, 'node_modules', '@dsh-workbench', 'shared'), 'dir');
  symlinkSync(join(coreDir, 'node_modules', 'which'), join(pkg, 'node_modules', 'which'), 'dir');
  const bin = join(root, 'bin');
  mkdirSync(bin, { recursive: true });
  const marker = join(root, 'pnpm-called.log');
  const pnpm = join(bin, 'pnpm');
  writeFileSync(pnpm, `#!/bin/sh\necho called >> "${marker}"\nexit 0\n`, 'utf8');
  chmodSync(pnpm, 0o755);
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    DSH_HOME: root,
    DSH_WORKBENCH_HOME: '',
    DSH_WB_SHELL_ROOT: '',
    DSH_WB_NODE: process.execPath,
    DSH_WB_PNPM: '',
    PATH: [bin, process.env.PATH].filter(Boolean).join(delimiter),
  };
  return { root, script: join(scripts, 'seed-workshop.sh'), runner: join(scripts, 'seed-workshop-runner.mjs'), env, marker };
}

describe.skipIf(!bashAvailable)('POSIX 入口与 runner 的模式校验', () => {
  it('★ 未知模式在写文件与起进程前被拒，并列出可用模式', () => {
    const f = fixture();
    const result = spawnSync('bash', [f.script, 'bogus'], { cwd: f.root, env: f.env, encoding: 'utf8' });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('bogus');
    expect(result.stderr).toContain('entry、sync、full、skeleton');
    expect(existsSync(join(f.root, 'workbench'))).toBe(false);
    expect(existsSync(f.marker)).toBe(false);
  });

  it('★ runner 直接收到未知模式同样拒绝，不写工坊', () => {
    const f = fixture();
    const result = spawnSync(process.execPath, [f.runner, 'bogus'], { cwd: f.root, env: f.env, encoding: 'utf8' });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('bogus');
    expect(result.stderr).toContain('entry、sync、full、skeleton');
    expect(existsSync(join(f.root, 'workbench'))).toBe(false);
    expect(existsSync(f.marker)).toBe(false);
  });

  it('★ skeleton 与 full 同义：建骨架并装依赖', () => {
    const f = fixture();
    const result = spawnSync('bash', [f.script, 'skeleton'], { cwd: f.root, env: f.env, encoding: 'utf8' });
    expect(result.status).toBe(0);
    expect(existsSync(join(f.root, 'workbench', 'diy', 'package.json'))).toBe(true);
    expect(existsSync(join(f.root, 'workbench', 'bin', 'dsh-wb-module'))).toBe(true);
    expect(existsSync(f.marker)).toBe(true);
  });

  it('★ runner 的 skeleton 也归一为 full', () => {
    const f = fixture();
    const result = spawnSync(process.execPath, [f.runner, 'skeleton'], { cwd: f.root, env: f.env, encoding: 'utf8' });
    expect(result.status).toBe(0);
    expect(existsSync(join(f.root, 'workbench', 'diy', 'package.json'))).toBe(true);
    expect(existsSync(f.marker)).toBe(true);
  });

  it('★ 无参数仍是 full：建骨架、写入口并装依赖', () => {
    const f = fixture();
    const result = spawnSync('bash', [f.script], { cwd: f.root, env: f.env, encoding: 'utf8' });
    expect(result.status).toBe(0);
    expect(existsSync(join(f.root, 'workbench', 'diy', 'package.json'))).toBe(true);
    expect(existsSync(join(f.root, 'workbench', 'bin', 'dsh-wb-module'))).toBe(true);
    expect(existsSync(f.marker)).toBe(true);
  });

  it('★ DSH_WB_PNPM 覆盖仍生效，命令串按共享拆分（带引号路径也认）', () => {
    const f = fixture();
    const scriptDir = join(f.root, 'pnpm dir');
    mkdirSync(scriptDir, { recursive: true });
    const overrideMarker = join(f.root, 'override-called.log');
    const script = join(scriptDir, 'fake pnpm.mjs');
    writeFileSync(
      script,
      `import { appendFileSync } from 'node:fs';\nappendFileSync(${JSON.stringify(overrideMarker)}, 'called\\n');\n`,
      'utf8',
    );
    const env = { ...f.env, DSH_WB_PNPM: `'${process.execPath}' '${script}'` };
    const result = spawnSync('bash', [f.script, 'full'], { cwd: f.root, env, encoding: 'utf8' });
    expect(result.status).toBe(0);
    expect(existsSync(overrideMarker)).toBe(true);
    expect(existsSync(f.marker)).toBe(false);
    expect(existsSync(join(f.root, 'workbench', 'diy', 'package.json'))).toBe(true);
  });
});
