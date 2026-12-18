import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { runRelease } from '../../../src/release/release.mjs';
import { packageManagerOf } from '../../../src/release/pm.mjs';
import { scriptFailureText } from '../../../src/release/script-failure.mjs';
import { withCleanup } from '../lib.mjs';

function manifestOf(extra = {}) {
  return {
    name: '@demo/gate-probe',
    version: '0.1.0',
    private: true,
    scripts: { build: 'x', typecheck: 'x', test: 'x', selfcheck: 'x' },
    dsh: { workbench: { unit: 'gate-probe' } },
    ...extra,
  };
}

function probeOf(manifest = manifestOf()) {
  const dir = mkdtempSync(join(tmpdir(), 'wb-gate-failure-'));
  writeFileSync(join(dir, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  writeFileSync(join(dir, 'design.json'), `${JSON.stringify({ acceptance: [{ step: '打开' }] })}\n`);
  writeFileSync(join(dir, 'cordis.patch.yml'), '- id: gate-probe\n');
  writeFileSync(join(dir, 'CHANGELOG.md'), '# 更新日志\n');
  return dir;
}

function scriptTextOf(overrides = {}) {
  const node = { version: 'v24.22.3', path: '/opt/wb/node' };
  return scriptFailureText({
    pm: 'pnpm',
    script: 'test',
    status: 1,
    stdout: '',
    stderr: '',
    captured: true,
    node,
    ...overrides,
  });
}

function expectTextOf(label, text, wanted, forbidden = []) {
  for (const one of wanted) if (!text.includes(one)) throw new Error(`${label}：缺「${one}」`);
  for (const one of forbidden) if (text.includes(one)) throw new Error(`${label}：不该出现「${one}」`);
}

function fakeOf(failure) {
  const calls = [];
  const exec = (command, argv) => {
    calls.push([command, ...argv]);
    if (failure !== undefined && argv[0] === 'run' && argv[1] === failure.script) return failure.result;
    return { status: 0, stdout: '', stderr: '' };
  };
  return { calls, exec };
}

function gateRunOf(dir, fake) {
  const printed = [];
  return {
    printed,
    run: () =>
      runRelease({
        root: dir,
        home: mkdtempSync(join(tmpdir(), 'wb-gate-home-')),
        args: ['--gate', '--json'],
        exec: fake.exec,
        out: (text) => printed.push(String(text)),
        err: () => {},
      }),
  };
}

async function failureOf(run) {
  try {
    await run();
    return undefined;
  } catch (error) {
    return error;
  }
}

export const checks = [
  {
    title: '包管理器按 packageManager / lockfile 认，不写死 npm',
    run(_ctx, report) {
      const roots = [];
      const expectPm = (label, manifest, wanted, prepare) => {
        const dir = probeOf(manifest);
        roots.push(dir);
        if (prepare !== undefined) prepare(dir);
        const got = packageManagerOf(dir);
        if (got !== wanted) throw new Error(`${label}：认成 ${got}，应该是 ${wanted}`);
      };
      try {
        expectPm('packageManager 字段', manifestOf({ packageManager: 'pnpm@10.32.1' }), 'pnpm');
        expectPm('pnpm-lock.yaml', manifestOf(), 'pnpm', (dir) =>
          writeFileSync(join(dir, 'pnpm-lock.yaml'), 'lockfileVersion: 9\n'),
        );
        expectPm('yarn.lock', manifestOf(), 'yarn', (dir) => writeFileSync(join(dir, 'yarn.lock'), '# yarn\n'));
        expectPm('没有线索', manifestOf(), 'npm', (dir) => mkdirSync(join(dir, '.git')));
        report('包管理器按 packageManager / lockfile 认，不写死 npm', true);
      } catch (error) {
        report('包管理器按 packageManager / lockfile 认，不写死 npm', false, error.message);
      } finally {
        for (const root of roots) rmSync(root, { recursive: true, force: true });
      }
    },
  },
  {
    title: '启动失败与用例失败分开：前者说依赖 / 环境，后者说先修用例',
    run(_ctx, report) {
      const startup = scriptTextOf({ stderr: 'Error: Cannot find native binding. dlopen(...) different Team IDs' });
      expectTextOf('环境问题', startup, ['测试启动失败', 'v24.22.3', '/opt/wb/node', 'pnpm run test'], ['先修用例']);

      const failed = scriptTextOf({ stdout: 'Tests  3 failed | 18 passed' });
      expectTextOf('用例失败', failed, ['pnpm run test 失败', '先修用例']);

      const silent = scriptTextOf();
      expectTextOf('没有输出', silent, ['没有启动']);

      const inherited = scriptTextOf({ captured: false });
      expectTextOf('没拿到输出', inherited, ['先修这一项'], ['启动失败', '先修用例']);

      report('启动失败与用例失败分开：前者说依赖 / 环境，后者说先修用例', true);
    },
  },
  {
    title: '--gate 跑起来：环境问题与 engines 不满足都进 JSON reason，带命令与 node 版本',
    async run(_ctx, report) {
      const title = '--gate 跑起来：环境问题与 engines 不满足都进 JSON reason，带命令与 node 版本';
      const startupDir = probeOf(manifestOf({ packageManager: 'pnpm@10.32.1' }));
      const enginesDir = probeOf(manifestOf({ engines: { node: '>=99' } }));
      await withCleanup(title, report, [startupDir, enginesDir], async () => {
        const fake = fakeOf({
          script: 'test',
          result: { status: 1, stdout: '', stderr: 'Error: Cannot find native binding' },
        });
        const { printed, run } = gateRunOf(startupDir, fake);
        const error = await failureOf(run);
        if (error === undefined) throw new Error('门禁失败却没抛');
        expectTextOf('gate reason', String(error.message), ['测试启动失败', process.version]);
        if (!fake.calls.some((one) => one[0] === 'pnpm' && one[1] === 'run' && one[2] === 'test')) {
          throw new Error('没用仓库的包管理器');
        }
        const payload = JSON.parse(printed.at(-1) ?? '{}');
        if (payload.ok !== false || payload.gate !== true) throw new Error('JSON 失败负载没写全');
        expectTextOf('JSON reason', String(payload.reason), ['测试启动失败']);

        const engineError = await failureOf(
          gateRunOf(
            enginesDir,
            fakeOf({ script: 'test', result: { status: 1, stdout: 'Tests  1 failed', stderr: '' } }),
          ).run,
        );
        if (engineError === undefined) throw new Error('engines 不满足却没抛');
        expectTextOf('engines', String(engineError.message), ['仓库要求 node >=99', process.version]);
      });
    },
  },
];
