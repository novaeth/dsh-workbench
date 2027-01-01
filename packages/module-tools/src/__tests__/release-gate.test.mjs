import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { runRelease } from '../release/release.mjs';
import { runModuleCli } from '../release/release-gate.mjs';
import { ReleaseError } from '../release/release-util.mjs';

const roots = [];

function fixture({ design = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'wb-gate-'));
  roots.push(root);
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({
      name: '@t/demo',
      version: '1.0.0',
      dsh: { workbench: { unit: 'demo' } },
    }),
  );
  if (design) writeFileSync(join(root, 'design.json'), '{}');
  return root;
}

function execOf(calls, statusOf = () => 0) {
  return (command, argv = []) => {
    calls.push([command, ...argv]);
    return { status: statusOf(command, argv), stdout: '', stderr: '' };
  };
}

const run = (root, calls, statusOf) =>
  runRelease({
    root,
    args: ['--gate', '--json'],
    exec: execOf(calls, statusOf),
    home: join(root, '.home'),
    out: () => {},
    err: () => {},
  });

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('发布 CLI runner', () => {
  it('publish 与 release 共用同一个 CLI runner：argv 带命令、参数与 --cwd', () => {
    const calls = [];
    runModuleCli(execOf(calls), '/r', ['check', '--package', '@t/demo'], {
      cwd: '/r',
      capture: false,
      err: () => {},
    });
    expect(calls[0]?.[0]).toBe(process.execPath);
    expect(calls[0]?.[1]).toContain('dsh-wb-module.mjs');
    expect(calls[0]?.slice(2)).toEqual(['check', '--package', '@t/demo', '--cwd', '/r']);
  });
});

describe('release --gate', () => {
  it('--contract 问能力：不看清单，直接说契约版本', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wb-contract-'));
    roots.push(root);
    const lines = [];
    const payload = await runRelease({
      root,
      args: ['--contract'],
      exec: execOf([]),
      home: join(root, '.home'),
      out: (line) => lines.push(line),
      err: () => {},
    });
    expect(payload).toMatchObject({ contract: 1, gate: true, argvOnly: true, verifyFirst: true });
    expect(JSON.parse(lines[0])).toEqual(payload);
  });

  it('跑固定六项，构建不投放：build 带 --no-push', async () => {
    const root = fixture();
    const calls = [];
    const summary = await run(root, calls);
    expect(summary).toMatchObject({ ok: true, gate: true, name: '@t/demo', unit: 'demo' });
    expect(calls).toHaveLength(6);
    expect(calls[0]?.slice(2)).toEqual(['build', '--no-push', '--cwd', root]);
    expect(calls[1]).toEqual(['npm', 'run', 'typecheck']);
    expect(calls[2]).toEqual(['npm', 'run', 'test']);
    expect(calls[3]).toEqual(['npm', 'run', 'selfcheck']);
    expect(calls[4]?.slice(2)).toEqual(['check', '--package', '@t/demo', '--cwd', root]);
    expect(calls[5]?.slice(2)).toEqual(['design', 'check', '--cwd', root]);
  });

  it('fails with code 1 when one of the six is red', async () => {
    const root = fixture();
    const calls = [];
    await expect(run(root, calls, (command, argv) => (argv.includes('test') ? 1 : 0))).rejects.toMatchObject({
      code: 1,
    });
  });

  it('refuses to run without design.json', async () => {
    const root = fixture({ design: false });
    await expect(run(root, [])).rejects.toMatchObject({ code: 2 });
  });

  it('refuses stray flags with code 2', async () => {
    const root = fixture();
    const error = await runRelease({
      root,
      args: ['--gate', '--preflight'],
      exec: execOf([]),
      home: join(root, '.home'),
      out: () => {},
      err: () => {},
    }).catch((caught) => caught);
    expect(error).toBeInstanceOf(ReleaseError);
    expect(error.code).toBe(2);
    expect(error.message).toContain('--gate 只跑门禁');
  });
});
