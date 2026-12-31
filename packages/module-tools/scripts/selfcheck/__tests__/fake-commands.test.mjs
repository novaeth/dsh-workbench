import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { createFakeCommands, fail, ok } from '../checks/fake-commands.mjs';

function rootOf() {
  const root = mkdtempSync(join(tmpdir(), 'wb-fake-'));
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: '@demo/probe', version: '0.1.0' }));
  return root;
}

describe('createFakeCommands', () => {
  it('npm 视图按已发版本答，publish 记账，pack 写 tarball', () => {
    const root = rootOf();
    const fake = createFakeCommands({ root, plan: { versions: ['0.1.0'] }, defaultFiles: [{ path: 'client.js', size: 1 }] });
    expect(fake.exec('npm', ['view', '@demo/probe@0.1.0', 'version'], {})).toEqual(ok('{"version":"0.1.0"}'));
    expect(fake.exec('npm', ['view', '@demo/probe@0.2.0', 'version'], {}).status).toBe(1);
    expect(fake.exec('npm', ['pack', '--dry-run', '--json'], {})).toEqual(
      ok(JSON.stringify([{ files: [{ path: 'client.js', size: 1 }] }])),
    );
    expect(fake.exec('npm', ['publish'], {}).status).toBe(0);
    expect(fake.state.publishCalls).toBe(1);
    expect(fake.state.published.has('0.1.0')).toBe(true);
    expect(fake.exec('npm', ['pack', '--json'], {}).status).toBe(0);
    expect(existsSync(join(root, 'demo-probe-0.1.0.tgz'))).toBe(true);
  });

  it('git 记账 commit/tag/push 与暂存删除', () => {
    const fake = createFakeCommands({ root: '/repo', plan: { authorName: 'demo', dirty: ' M a.ts\n' } });
    expect(fake.exec('git', ['rev-parse', '--show-toplevel'], {})).toEqual(ok('/repo'));
    expect(fake.exec('git', ['config', 'user.name'], {})).toEqual(ok('demo\n'));
    expect(fake.exec('git', ['status', '--porcelain'], {})).toEqual(ok(' M a.ts\n'));
    fake.exec('git', ['add', '--', 'client.js'], {});
    fake.exec('git', ['rm', 'old.js'], {});
    fake.exec('git', ['-c', 'x=y', 'commit', '-m', 'msg'], {});
    fake.exec('git', ['tag', 'v0.1.0'], {});
    fake.exec('git', ['tag', '-l', 'v0.1.0'], {});
    fake.exec('git', ['push'], {});
    expect(fake.state.staged).toEqual(['client.js']);
    expect(fake.state.removals).toEqual(['rm']);
    expect(fake.state.commits).toBe(1);
    expect(fake.state.commitIdentities).toEqual(['-c x=y commit -m msg']);
    expect(fake.state.pushes).toBe(1);
    expect(fake.exec('git', ['rev-parse', '-q', '--verify', 'refs/tags/v0.1.0'], {}).status).toBe(0);
  });

  it('results 模式支持 calls、push 队列与远端前进', () => {
    const fake = createFakeCommands({
      results: {
        hasHead: false,
        remoteHead: 'b'.repeat(40),
        remoteAfterPush: 'c'.repeat(40),
        status: fail('dirty'),
        fetch: fail('auth'),
        pushes: [fail('non-fast-forward'), ok()],
      },
    });
    expect(fake.exec('git', ['rev-parse', '--verify', 'HEAD'], {}).status).toBe(1);
    expect(fake.exec('git', ['status', '--porcelain'], {})).toEqual(fail('dirty'));
    expect(fake.exec('git', ['fetch', 'origin'], {})).toEqual(fail('auth'));
    expect(fake.exec('git', ['push', 'origin', 'main'], {}).status).toBe(1);
    expect(fake.exec('git', ['push', 'origin', 'main'], {}).status).toBe(0);
    expect(fake.exec('git', ['rev-parse', 'origin/main'], {})).toEqual(ok(`${'c'.repeat(40)}\n`));
    expect(fake.calls.length).toBe(6);
    expect(fake.calls[0]).toEqual({ command: 'git', argv: ['rev-parse', '--verify', 'HEAD'], options: {} });
  });

  it('结果预置与默认文件清单都能工作', () => {
    const fake = createFakeCommands({
      results: { files: ['client.js', 'package.json'], url: 'https://example.test/m.git' },
      defaultFiles: ['fallback.js'],
    });
    expect(fake.exec('npm', ['pack', '--dry-run', '--json'], {})).toEqual(
      ok(JSON.stringify([{ files: [{ path: 'client.js' }, { path: 'package.json' }] }])),
    );
    expect(fake.exec('git', ['remote', 'get-url', 'origin'], {})).toEqual(ok('https://example.test/m.git\n'));
    expect(createFakeCommands({ defaultFiles: ['fallback.js'] }).exec('npm', ['pack', '--dry-run'], {})).toEqual(
      ok(JSON.stringify([{ files: [{ path: 'fallback.js' }] }])),
    );
  });
});
