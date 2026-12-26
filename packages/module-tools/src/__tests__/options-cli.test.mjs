import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ReleaseError, runRelease } from '../release/release.mjs';
import { targetInfoOf } from '../release/release-target.mjs';
import { parseOptions } from '../support/options.mjs';

const BIN = fileURLToPath(new URL('../../bin/dsh-wb-module.mjs', import.meta.url));

function runCli(args) {
  const result = spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8' });
  return { code: result.status, out: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

describe('各命令的选项缺值口径', () => {
  it('check --package --json 报 --package 缺值，而不是把 --json 当包名', () => {
    const result = runCli(['check', '--package', '--json']);

    expect(result.code).toBe(2);
    expect(result.out).toContain('--package');
    expect(result.out).toContain('需要提供值');
    expect(result.out).not.toContain('没有这个模块');
  });

  it('check --only kit --file --files 报 --file 缺值', () => {
    const result = runCli(['check', '--only', 'kit', '--file', '--files']);

    expect(result.code).toBe(2);
    expect(result.out).toContain('--file');
    expect(result.out).toContain('需要提供值');
  });

  it('init 的 --dir 后紧跟另一个 flag 时退出 2 并点名 --dir', () => {
    const result = runCli(['init', 'demo', '--dir', '--template', 'diy']);

    expect(result.code).toBe(2);
    expect(result.out).toContain('--dir');
    expect(result.out).toContain('后需要提供目录');
  });

  it('market-init 的 --ref 后紧跟 --json 时退出 2 并点名 --ref', () => {
    const result = runCli(['market-init', 'origin', '--ref', '--json']);

    expect(result.code).toBe(2);
    expect(result.out).toContain('--ref');
    expect(result.out).toContain('需要提供值');
  });

  it('release 不把下一个 flag 当值，末尾缺值也不再静默回退', async () => {
    const author = await runRelease({ root: '/nonexistent', args: ['--author', '--git'] }).catch((one) => one);
    expect(author).toBeInstanceOf(ReleaseError);
    expect(author.message).toContain('--author');
    expect(author.code).toBe(2);

    const out = await runRelease({ root: '/nonexistent', args: ['--out'] }).catch((one) => one);
    expect(out).toBeInstanceOf(ReleaseError);
    expect(out.message).toContain('--out');
    expect(out.code).toBe(2);

    const git = await runRelease({ root: '/nonexistent', args: ['--git'] }).catch((one) => one);
    expect(git).toBeInstanceOf(ReleaseError);
    expect(git.message).not.toContain('--git 后需要提供值');
  });

  it('release --git 没有值时回退 origin，并真的去读 origin', () => {
    const calls = [];
    const ok = (stdout) => ({ status: 0, stdout, stderr: '' });
    const exec = (command, argv) => {
      calls.push([command, ...argv]);
      if (command === 'npm') return ok('[{"files":[{"path":"package.json"}]}]');
      if (argv.includes('--show-toplevel')) return ok('/tmp/demo\n');
      if (argv.includes('--abbrev-ref')) return ok('main\n');
      if (argv.includes('remote')) return ok('git@example.com:demo.git\n');
      if (argv.includes('status')) return ok('');
      return { status: 1, stdout: '', stderr: '' };
    };
    const options = parseOptions(['--git'], { optional: ['--git'] });
    const info = targetInfoOf(
      '/tmp/demo',
      { name: '@t/demo', dsh: { workbench: { unit: 'demo' } } },
      options,
      '/tmp/demo-home',
      exec,
      'git',
      undefined,
    );

    expect(info).toMatchObject({ target: 'git', remote: 'origin', url: 'git@example.com:demo.git' });
    expect(calls).toContainEqual(['git', '-C', '/tmp/demo', 'remote', 'get-url', 'origin']);
  });
});
