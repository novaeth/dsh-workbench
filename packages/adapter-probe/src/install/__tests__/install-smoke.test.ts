import { afterEach, describe, expect, it, vi } from 'vitest';
import { smokeInstalledCli, versionCommandLine } from '../install-smoke.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

const DIR = '/wb/opencli/toolchain';

function runner(result: { ok: boolean; detail: string }) {
  return vi.fn(async () => result);
}

describe('smokeInstalledCli', () => {
  it('命令回的就是那棵树的版本 → 过', async () => {
    const run = runner({ ok: true, detail: '2.2.0' });

    const verdict = await smokeInstalledCli({ command: 'opencli', dir: DIR, run, pin: '2.2.0' });

    expect(verdict).toEqual({ ok: true, detail: '2.2.0' });
    expect(run).toHaveBeenCalledWith("'opencli' --version");
  });

  it('★ 装到了 A，命令回的却是别的版本 → 说清"装到哪"和"要哪个"', async () => {
    const verdict = await smokeInstalledCli({
      command: 'opencli',
      dir: DIR,
      run: runner({ ok: true, detail: '2.3.0' }),
      pin: '2.2.0',
    });

    expect(verdict.ok).toBe(false);
    expect(verdict.detail).toContain(DIR);
    expect(verdict.detail).toContain('2.3.0');
    expect(verdict.detail).toContain('2.2.0');
  });

  it('★ 命令没跑通 → 把树被指向别处时那句原文带出来', async () => {
    const verdict = await smokeInstalledCli({
      command: 'C:\\Users\\me\\.dsh\\workbench\\opencli\\bin\\opencli.cmd',
      dir: DIR,
      run: runner({ ok: false, detail: 'dsh-workbench: opencli 的隔离运行时还没装好（D:\\wb\\opencli\\toolchain）。' }),
      pin: '2.2.0',
    });

    expect(verdict.ok).toBe(false);
    expect(verdict.detail).toContain(DIR);
    expect(verdict.detail).toContain('D:\\wb\\opencli\\toolchain');
  });

  it('没输出 → 说"没有输出"，不留空', async () => {
    const verdict = await smokeInstalledCli({
      command: 'opencli',
      dir: DIR,
      run: runner({ ok: false, detail: '  ' }),
      pin: '2.2.0',
    });

    expect(verdict.detail).toContain('没有输出');
  });

  it('★ 没给 pin 时认 DSH_WB_OPENCLI_PIN 的灰度值', async () => {
    vi.stubEnv('DSH_WB_OPENCLI_PIN', '2.2.0');

    const verdict = await smokeInstalledCli({
      command: 'opencli',
      dir: DIR,
      run: runner({ ok: true, detail: '2.2.0' }),
    });

    expect(verdict).toEqual({ ok: true, detail: '2.2.0' });
  });

  it('★ pin 落在支持区间外 → 版本就算等于 pin 也不认', async () => {
    const verdict = await smokeInstalledCli({
      command: 'opencli',
      dir: DIR,
      run: runner({ ok: true, detail: '3.0.0' }),
      pin: '3.0.0',
    });

    expect(verdict.ok).toBe(false);
    expect(verdict.detail).toContain('3.0.0');
  });
});

describe('versionCommandLine', () => {
  it('路径带空格 → 整段带引号', () => {
    expect(versionCommandLine('C:\\Users\\John Smith\\opencli.cmd', 'win32')).toBe(
      "'C:\\Users\\John Smith\\opencli.cmd' --version",
    );
    expect(versionCommandLine('opencli', 'linux')).toBe("'opencli' --version");
  });
});
