import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DshShell } from '@dsh-workbench/shared/host-internal/base';
import { createSeam } from '@dsh-workbench/shared/host-internal/seam';
import { createFakeShell } from '@dsh-workbench/shared/testing';

function seamFor(shell: DshShell) {
  return createSeam({ shell, runtimeRoot: '/tmp/wb-seam-test' });
}

const homes: string[] = [];

beforeEach(() => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-channel-home-'));
  homes.push(home);
  vi.stubEnv('DSH_HOME', home);
  const cliDir = path.join(home, 'workbench', 'opencli', 'toolchain', 'node_modules', '@jackwener', 'opencli');
  fs.mkdirSync(cliDir, { recursive: true });
  fs.writeFileSync(path.join(cliDir, 'package.json'), JSON.stringify({ version: '2.2.0' }), 'utf8');
});

afterEach(() => {
  vi.unstubAllEnvs();
  for (const home of homes.splice(0)) fs.rmSync(home, { recursive: true, force: true });
});
import type { CallOverrides, RequestRecipe } from '@dsh-workbench/shared/host-internal/base';
import { createDataReader } from '../index.js';
import { createChannelReader } from '../channel.js';

function channelSiteDir(): string {
  const home = process.env.DSH_HOME ?? '';
  return path.join(home, 'workbench', 'opencli', 'home', '.opencli', 'clis', 'workbench');
}

const COOKIE: RequestRecipe = {
  origin: 'https://x.example.com',
  request: { method: 'GET', path: '/api/balance' },
  response: { kind: 'json', path: 'data' },
};

const CSRF: RequestRecipe = {
  origin: 'https://git.example.com',
  auth: { source: { kind: 'cookieValue', name: 'XSRF-TOKEN' }, place: { in: 'header', name: 'X-XSRF-TOKEN' } },
  request: { method: 'POST', path: '/api/issues', contentType: 'form', body: { title: 't' } },
  response: { kind: 'json' },
};

const BEARER: RequestRecipe = {
  origin: 'https://x.example.com',
  auth: {
    source: { kind: 'endpoint', url: '/api/auth/refresh', method: 'POST', path: 'data.token' },
    place: { in: 'header', name: 'authorization', prefix: 'Bearer ' },
  },
  request: { method: 'GET', path: '/api/me' },
};

function readerOf(
  plan: Parameters<typeof createFakeShell>[0],
  channel = true,
  installed = true,
) {
  const fake = createFakeShell(plan);
  return {
    reader: createDataReader({ seam: seamFor(fake.shell), channel, channelInstalled: () => installed }),
    fake,
  };
}

describe('channel · 哪些配方走通道', () => {
  function moduleReaderOf(
    recipe: RequestRecipe,
    overrides: CallOverrides = {},
    options: { enabled?: boolean } = {},
  ) {
    const fake = createFakeShell([
      { stdout: JSON.stringify({ ok: true, data: { ok: true, data: { data: 1 } } }) },
    ]);
    const reader = createChannelReader({
      installed: () => true,
      ...(options.enabled === undefined ? {} : { enabled: options.enabled }),
    });
    const result = reader.read({
      seam: seamFor(fake.shell),
      command: 'opencli',
      recipe,
      overrides,
    });
    return { result, fake };
  }

  it('cookie（默认）走 fetch', async () => {
    const { result, fake } = moduleReaderOf(COOKIE);
    const got = await result;
    expect(got).toEqual({ ok: true, data: 1 });
    const command = fake.commands()[0] ?? '';
    expect(command).toContain("'workbench' 'fetch' '--api' '1'");
    expect(command).toContain("'--jar' 'cookie'");
    expect(command).not.toContain("'--cookie'");
    expect(command).not.toContain("'--method'");
  });

  it('cookieValue 带上 --cookie 与 --place', async () => {
    const { result, fake } = moduleReaderOf(CSRF);
    await result;
    const command = fake.commands()[0] ?? '';
    expect(command).toContain("'--cookie' 'XSRF-TOKEN'");
    expect(command).toContain("'--place' 'header:X-XSRF-TOKEN'");
    expect(command).toContain("'send'");
    expect(command).toContain("'--method' 'POST'");
  });

  it('endpoint / meta / global / storage / none 一律不走通道', async () => {
    const ineligible: RequestRecipe[] = [
      BEARER,
      { ...COOKIE, auth: { source: { kind: 'meta', name: 'csrf' }, place: { in: 'header', name: 'x' } } },
      { ...COOKIE, auth: { source: { kind: 'global', path: 'st.t' }, place: { in: 'header', name: 'x' } } },
      { ...COOKIE, auth: { kind: 'none' } },
    ];
    for (const recipe of ineligible) {
      const { result, fake } = moduleReaderOf(recipe);
      expect(await result).toBeUndefined();
      expect(fake.commands()).toHaveLength(0);
    }
  });

  it('URL 与 body 的编码在宿主侧算好，argv 里没有凭据值', async () => {
    const cookie = moduleReaderOf(COOKIE, { query: { limit: '5' } });
    await cookie.result;
    expect(cookie.fake.commands()[0]).toContain("'https://x.example.com/api/balance?limit=5'");
    const csrf = moduleReaderOf(CSRF);
    await csrf.result;
    expect(csrf.fake.commands()[0]).toContain("'title=t'");
    const json = moduleReaderOf({ ...COOKIE, request: { method: 'POST', path: '/a', body: { a: 1 } } });
    await json.result;
    expect(json.fake.commands()[0]).toContain("'{\"a\":1}'");
    expect(csrf.fake.commands()[0]).not.toContain('XSRF-TOKEN=');
  });
});

describe('channel · 端口怎么用', () => {
  it('通道通了就不发 eval；信封解包成 data', async () => {
    const { reader, fake } = readerOf([
      { stdout: JSON.stringify({ ok: true, data: { ok: true, data: { data: { balance: 3 } } } }) },
    ], true, false);
    const result = await reader.request(COOKIE);

    expect(result).toEqual({ ok: true, data: { balance: 3 } });
    expect(fake.commands()).toHaveLength(1);
    expect(fake.commands()[0]).toContain("'workbench' 'fetch'");
    expect(fake.commands().join(' ')).not.toContain("'eval'");
    expect(fake.commands().join(' ')).not.toContain('plugin ');
  });

  it('装一次就够：第二个配方不再装', async () => {
    const { reader, fake } = readerOf(
      [
        { stdout: JSON.stringify({ ok: true, data: { ok: true, data: { data: 1 } } }) },
        { stdout: JSON.stringify({ ok: true, data: { ok: true, data: { data: 2 } } }) },
      ],
      true,
      false,
    );
    await reader.request(COOKIE);
    await reader.request(COOKIE);

    expect(fake.commands()).toHaveLength(2);
  });

  it('submit 走 send，带 --method 与表单体', async () => {
    const { reader, fake } = readerOf(
      [{ stdout: JSON.stringify({ ok: true, data: { ok: true, data: { id: 9 } } }) }],
      true,
      false,
    );
    const result = await reader.submit(CSRF);

    expect(result).toEqual({ ok: true, data: { id: 9 } });
    expect(fake.commands()[0]).toContain("'send'");
    expect(fake.commands()[0]).toContain("'--content-type' 'form'");
    expect(fake.commands()[0]).toContain("'title=t'");
  });

  it('通道跑不起来 → 回落页面脚本，且只回落一次', async () => {
    const { reader, fake } = readerOf([
      { exitCode: 1, stderr: 'command not found' },
      { stdout: JSON.stringify({ ok: true, data: { ok: true, data: { viaEval: true } } }) },
    ], true, false);
    const result = await reader.request(COOKIE);

    expect(result).toEqual({ ok: true, data: { viaEval: true } });
    expect(fake.commands()[1]).toContain("'eval'");
  });

  it('回落之后一直走页面脚本，不再试通道', async () => {
    const { reader, fake } = readerOf([
      { exitCode: 1 },
      { stdout: JSON.stringify({ ok: true, data: 1 }) },
      { stdout: JSON.stringify({ ok: true, data: 2 }) },
    ], true, false);
    await reader.request(COOKIE);
    await reader.request(COOKIE);

    expect(fake.commands().filter((one) => one.includes("'fetch'"))).toHaveLength(1);
  });

  it('通道读命令抛错 → 静默回落页面脚本，之后不再试通道', async () => {
    const fake = createFakeShell([
      { stdout: JSON.stringify({ ok: true, data: { ok: true, data: { viaEval: true } } }) },
      { stdout: JSON.stringify({ ok: true, data: { ok: true, data: { second: true } } }) },
    ]);
    const base = seamFor(fake.shell);
    let channelRuns = 0;
    const seam = {
      ...base,
      run: (request: Parameters<typeof base.run>[0]) => {
        if (request.command?.includes("'workbench' 'fetch'") === true) {
          channelRuns += 1;
          return Promise.reject(new Error('通道读炸了'));
        }
        return base.run(request);
      },
    };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const reader = createDataReader({ seam, channel: true, channelInstalled: () => true });
      expect(await reader.request(COOKIE)).toEqual({ ok: true, data: { viaEval: true } });
      expect(warn).not.toHaveBeenCalled();
      expect(await reader.request(COOKIE)).toEqual({ ok: true, data: { second: true } });
      expect(channelRuns).toBe(1);
    } finally {
      warn.mockRestore();
    }
  });

  it('信封回了就不再回落：auth / http 按页面码映射', async () => {
    const { reader, fake } = readerOf([
      { stdout: JSON.stringify({ ok: false, code: 'not-logged-in' }) },
    ], true, false);
    const result = await reader.request({ ...COOKIE, loginUrl: 'https://x.example.com/login' });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('auth');
      expect(result.error.helpUrl).toBe('https://x.example.com/login');
      expect(result.error.pageCode).toBe('not-logged-in');
    }
    expect(fake.commands().join(' ')).not.toContain("'eval'");
  });

  it('通道给 http-503 → http + status', async () => {
    const { reader } = readerOf(
      [{ stdout: JSON.stringify({ ok: false, code: 'http-503', message: '炸' }) }],
      true,
      false,
    );
    const result = await reader.request(COOKIE);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('http');
      expect(result.error.status).toBe(503);
    }
  });

  it('通道失败缺消息回退到读不到（码），不带 hint', async () => {
    const { reader } = readerOf(
      [{ stdout: JSON.stringify({ ok: false, code: 'shape', hint: '重试' }) }],
      true,
      false,
    );
    const result = await reader.request(COOKIE);
    expect(result).toEqual({
      ok: false,
      error: { code: 'parse', pageCode: 'shape', message: '读不到（shape）' },
    });
  });

  it('通道失败缺码和消息时按 unknown 兜底', async () => {
    const { reader } = readerOf([{ stdout: JSON.stringify({ ok: false }) }], true, false);
    const result = await reader.request(COOKIE);
    expect(result).toEqual({
      ok: false,
      error: { code: 'browser', message: '读不到（unknown）' },
    });
  });

  it('text 响应原样回字符串', async () => {
    const { reader } = readerOf(
      [{ stdout: JSON.stringify({ ok: true, text: '<rss />' }) }],
      true,
      false,
    );
    const result = await reader.request({ ...COOKIE, response: { kind: 'text' } });
    expect(result).toEqual({ ok: true, data: '<rss />' });
  });

  it('★ 通道装成用户 adapter 站点，只留运行所需文件且不跑 plugin 命令', async () => {
    const { reader, fake } = readerOf([
      { stdout: JSON.stringify({ ok: true, data: { ok: true, data: { data: { balance: 3 } } } }) },
    ], true, false);

    const result = await reader.request(COOKIE);

    expect(result).toEqual({ ok: true, data: { balance: 3 } });
    expect(fs.readdirSync(channelSiteDir()).sort()).toEqual([
      'core.js',
      'fetch.js',
      'opencli-plugin.json',
      'package.json',
      'send.js',
    ]);
    expect(fake.commands()).toHaveLength(1);
    expect(fake.commands()[0]).toContain("'workbench' 'fetch'");
    expect(fake.commands().join(' ')).not.toContain('plugin ');
  });

  it('channel: false 时一条通道命令都不发', async () => {
    const { reader, fake } = readerOf([{ stdout: JSON.stringify({ ok: true, data: 1 }) }], false, false);
    await reader.request(COOKIE);

    expect(fake.commands()).toHaveLength(1);
    expect(fake.commands()[0]).toContain("'eval'");
  });
});
