import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROBE_TTL_MS } from '@dsh-workbench/shared/host-internal/runtime';
import { type Seam } from '@dsh-workbench/shared/host-internal/seam';
import { createProbePort, type WorkbenchProbePort } from '../../index.js';
import { binNeedOf } from '@dsh-workbench/shared/testing';
import { createFakeShell } from '@dsh-workbench/shared/testing';
import { createSeam } from '@dsh-workbench/shared/host-internal/seam';

function seamFor(shell: Parameters<typeof createSeam>[0]['shell']) {
  return createSeam({ shell, runtimeRoot: '/tmp/wb-seam-test' });
}


const homes: string[] = [];
let probeUnits: WorkbenchProbePort['probeUnits'];

beforeEach(() => {
  probeUnits = createProbePort().probeUnits;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  for (const home of homes.splice(0)) fs.rmSync(home, { recursive: true, force: true });
});

function seedDemo(): void {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-probe-cache-'));
  homes.push(home);
  vi.stubEnv('DSH_HOME', home);
  const dir = path.join(home, 'workbench', 'opencli', 'home', '.opencli', 'clis', 'demo');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'opencli-plugin.json'),
    JSON.stringify({ name: 'demo', version: '1.0.0' }),
    'utf8',
  );
}

const unitsOf = (id: string) => [
  {
    unit: id,
    needs: [{ kind: 'extension' as const, runtime: 'opencli', name: 'demo', commands: ['issues'], purpose: '测试' }],
  },
];

const listOf = (commands: string[]) => ({
  stdout: JSON.stringify(commands.map((command) => ({ site: 'demo', name: command }))),
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe('probeUnits 的保鲜期', () => {
  it('保鲜期内**不重探**（一轮 `plugin list` 回答所有套件，重复读不吃进程）', async () => {
    seedDemo();
    const fake = createFakeShell([listOf(['issues'])]);
    const units = unitsOf('cache-hit');

    const first = await probeUnits({ seam: seamFor(fake.shell), runtimeCommands: { opencli: 'opencli' }, units });
    const second = await probeUnits({ seam: seamFor(fake.shell), runtimeCommands: { opencli: 'opencli' }, units });

    expect(fake.calls).toHaveLength(1);
    expect(second).toEqual(first);
  });

  it('★ 过期之后必须**重探**：永久记忆会把"插件没装"永远答下去', async () => {
    seedDemo();
    const now = vi.spyOn(Date, 'now');
    now.mockReturnValue(1_000);
    const fake = createFakeShell([
      { stdout: '[]' },
      listOf(['issues']),
    ]);
    const units = unitsOf('cache-expire');

    expect((await probeUnits({ seam: seamFor(fake.shell), runtimeCommands: { opencli: 'opencli' }, units }))[0]?.status).toBe('outdated');
    expect((await probeUnits({ seam: seamFor(fake.shell), runtimeCommands: { opencli: 'opencli' }, units }))[0]?.status).toBe('outdated');
    expect(fake.calls).toHaveLength(1);

    now.mockReturnValue(1_000 + PROBE_TTL_MS);
    expect((await probeUnits({ seam: seamFor(fake.shell), runtimeCommands: { opencli: 'opencli' }, units }))[0]?.status).toBe('ok');
    expect(fake.calls).toHaveLength(2);
  });

  it('★ 探测失败的 unchecked 不缓存：下一轮马上重探，不把未知留 30 秒', async () => {
    const fake = createFakeShell([
      { timedOut: true, exitCode: 1 },
      { exitCode: 0, stdout: '/opt/workbench/bin/gitops\n' },
    ]);
    const units = [{ unit: 'bin-retry', needs: [binNeedOf('gitops')] }];

    expect((await probeUnits({ seam: seamFor(fake.shell), runtimeCommands: {}, units, managedBinDirs: ['/opt/workbench/bin'] }))[0]?.status).toBe('unchecked');
    expect((await probeUnits({ seam: seamFor(fake.shell), runtimeCommands: {}, units, managedBinDirs: ['/opt/workbench/bin'] }))[0]?.status).toBe('ok');
    expect(fake.calls).toHaveLength(2);
  });

  it('★ 扩展没探通（unchecked）也不缓存：下一轮马上重探', async () => {
    seedDemo();
    const fake = createFakeShell([
      { timedOut: true, exitCode: 1 },
      listOf(['issues']),
    ]);
    const units = unitsOf('ext-retry');

    expect((await probeUnits({ seam: seamFor(fake.shell), runtimeCommands: { opencli: 'opencli' }, units }))[0]?.status).toBe('unchecked');
    expect((await probeUnits({ seam: seamFor(fake.shell), runtimeCommands: { opencli: 'opencli' }, units }))[0]?.status).toBe('ok');
    expect(fake.calls).toHaveLength(2);
  });
  it('可选的 need 未探通不拖累 unit 缓存（有意：不放大冷启动探针开销）', async () => {
    seedDemo();
    const fake = createFakeShell([{ timedOut: true, exitCode: 1 }, listOf(['issues'])]);
    const units = [
      {
        unit: 'optional-probe',
        needs: [
          {
            kind: 'extension' as const,
            runtime: 'opencli',
            name: 'demo',
            commands: ['issues'],
            purpose: '测试',
            required: false,
          },
        ],
      },
    ];

    const first = await probeUnits({ seam: seamFor(fake.shell), runtimeCommands: { opencli: 'opencli' }, units });
    const second = await probeUnits({ seam: seamFor(fake.shell), runtimeCommands: { opencli: 'opencli' }, units });

    expect(fake.calls).toHaveLength(1);
    expect(second).toEqual(first);
  });
  it('`force`（用户按的 ⟳ / 刚动过机器）不吃保鲜期，一律重探', async () => {
    seedDemo();
    const fake = createFakeShell([
      { stdout: '[]' },
      listOf(['issues']),
    ]);
    const units = unitsOf('cache-force');

    expect((await probeUnits({ seam: seamFor(fake.shell), runtimeCommands: { opencli: 'opencli' }, units, force: true }))[0]?.status).toBe('outdated');
    expect((await probeUnits({ seam: seamFor(fake.shell), runtimeCommands: { opencli: 'opencli' }, units, force: true }))[0]?.status).toBe('ok');
    expect(fake.calls).toHaveLength(2);
  });

  it('两个 ProbePort 实例不共享缓存命中', async () => {
    seedDemo();
    const firstFake = createFakeShell([listOf(['issues'])]);
    const secondFake = createFakeShell([listOf(['issues'])]);
    const units = unitsOf('cache-instance');

    await createProbePort().probeUnits({ seam: seamFor(firstFake.shell), runtimeCommands: { opencli: 'opencli' }, units });
    await createProbePort().probeUnits({ seam: seamFor(secondFake.shell), runtimeCommands: { opencli: 'opencli' }, units });

    expect(firstFake.calls).toHaveLength(1);
    expect(secondFake.calls).toHaveLength(1);
  });

  it('同一个单元 id 的声明变化后重新判定', async () => {
    seedDemo();
    const fake = createFakeShell([listOf(['issues']), listOf(['issues'])]);
    const units = unitsOf('cache-declaration');
    const changed = [{
      unit: 'cache-declaration',
      needs: [{ ...units[0]!.needs[0]!, purpose: '声明已经变化' }],
    }];

    await probeUnits({ seam: seamFor(fake.shell), runtimeCommands: { opencli: 'opencli' }, units });
    await probeUnits({ seam: seamFor(fake.shell), runtimeCommands: { opencli: 'opencli' }, units: changed });

    expect(fake.calls).toHaveLength(2);
  });

  it('较旧 force 晚完成也不覆盖较新 force 写入的缓存', async () => {
    type RunResult = Awaited<ReturnType<Seam['run']>>;
    const older = deferred<RunResult>();
    const newer = deferred<RunResult>();
    const run = vi.fn()
      .mockImplementationOnce(() => older.promise)
      .mockImplementationOnce(() => newer.promise);
    const seam = { run } as unknown as Seam;
    const port = createProbePort({ managedBinDirs: ['/opt/workbench/bin'] });
    const input = {
      seam,
      runtimeCommands: {},
      units: [{ unit: 'force-order', needs: [binNeedOf('gh')] }],
      force: true,
    };

    const oldTask = port.probeUnits(input);
    const newTask = port.probeUnits(input);
    newer.resolve({ exitCode: 0, stdout: '/opt/workbench/bin/gh\n', stderr: '', timedOut: false, stalled: false, aborted: false } as RunResult);
    expect((await newTask)[0]?.status).toBe('ok');
    older.resolve({ exitCode: 1, stdout: '', stderr: '', timedOut: false, stalled: false, aborted: false } as RunResult);
    await oldTask;

    expect((await port.probeUnits({ ...input, force: false }))[0]?.status).toBe('ok');
    expect(run).toHaveBeenCalledTimes(2);
  });
});
